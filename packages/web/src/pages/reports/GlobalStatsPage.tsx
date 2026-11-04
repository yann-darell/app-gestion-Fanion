import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  listTerms,
  listSequences,
  TermRecord,
  SequenceRecord,
  useSelectionPersistence,
  fetchGlobalExamStats,
  generateGlobalExamStatsPdf,
  GlobalExamStatsData,
  DivisionStats,
} from "@fanion/shared";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface GlobalStatsPageProps {
  userRole?: string;
}


// Section complète par cycle (1er Cycle, 2nd Cycle) avec indicateurs explicites et détail des classes
function CycleSection({
  cycle,
  colorScheme,
  subTitle,
}: {
  cycle: DivisionStats;
  colorScheme: "violet" | "amber" | "teal" | "indigo";
  subTitle: string;
}) {
  const isPassing = (cycle.successRate ?? 0) >= 50;
  const failRate = cycle.failureRate ?? (cycle.successRate != null ? Number((100 - cycle.successRate).toFixed(2)) : null);
  const classes = cycle.classes || [];

  const theme = {
    violet: {
      border: "border-violet-300",
      bgHeader: "bg-violet-50/70",
      dot: "bg-violet-600",
    },
    amber: {
      border: "border-amber-300",
      bgHeader: "bg-amber-50/70",
      dot: "bg-amber-600",
    },
    teal: {
      border: "border-teal-300",
      bgHeader: "bg-teal-50/70",
      dot: "bg-teal-600",
    },
    indigo: {
      border: "border-indigo-300",
      bgHeader: "bg-indigo-50/70",
      dot: "bg-indigo-600",
    },
  }[colorScheme];

  return (
    <div className={`bg-white rounded-xl border-2 ${theme.border} shadow-sm overflow-hidden`}>
      {/* ─── En-tête du Cycle avec ses indicateurs clés ─── */}
      <div className={`px-5 py-4 ${theme.bgHeader} border-b border-line/70`}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <span className={`w-3 h-3 rounded-full ${theme.dot}`} />
            <h3 className="font-display font-bold text-lg text-ink tracking-wide">
              {cycle.label}
            </h3>
            <span className="text-xs text-slate font-medium hidden sm:inline">
              ({subTitle})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold text-ink bg-white px-2.5 py-1 rounded border border-line shadow-2xs">
              {cycle.totalStudents} élèves • {cycle.totalRanked} classés
            </span>
            <span className="text-xs font-mono font-semibold text-slate bg-white/80 px-2.5 py-1 rounded border border-line">
              Moyenne : <strong className="text-ink">{cycle.averageDisplay}</strong>/20
            </span>
          </div>
        </div>

        {/* Chiffres explicites : Taux Réussite vs Taux Échec */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center pt-1">
          {/* Taux de Réussite explicite */}
          <div className="bg-white rounded-lg p-3 border border-emerald-200 shadow-2xs">
            <span className="text-[11px] font-bold text-emerald-800 uppercase block mb-0.5">
              Taux de Réussite
            </span>
            <div className="flex items-baseline gap-2">
              <span
                className="text-2xl font-extrabold font-mono text-emerald-700 cursor-help"
                title={`Valeur exacte : ${cycle.successRate}%`}
              >
                {cycle.successRate != null ? `${cycle.successRate.toFixed(2)}%` : "—"}
              </span>
              <span className="text-xs text-slate font-mono">({cycle.successCount} admis)</span>
            </div>
          </div>

          {/* Taux d'Échec explicite */}
          <div className="bg-white rounded-lg p-3 border border-rose-200 shadow-2xs">
            <span className="text-[11px] font-bold text-rose-800 uppercase block mb-0.5">
              Taux d'Échec
            </span>
            <div className="flex items-baseline gap-2">
              <span
                className="text-2xl font-extrabold font-mono text-rose-700 cursor-help"
                title={`Valeur exacte : ${failRate}%`}
              >
                {failRate != null ? `${failRate.toFixed(2)}%` : "—"}
              </span>
              <span className="text-xs text-slate font-mono">
                ({Math.max(0, cycle.totalRanked - cycle.successCount)} non admis)
              </span>
            </div>
          </div>

          {/* Barre visuelle Réussite / Échec */}
          <div className="sm:col-span-2 bg-white rounded-lg p-3 border border-line/80 shadow-2xs">
            <div className="flex justify-between text-xs font-semibold mb-1">
              <span className="text-emerald-700 font-mono">Réussite : {cycle.successRate?.toFixed(1) ?? 0}%</span>
              <span className="text-rose-600 font-mono">Échec : {failRate?.toFixed(1) ?? 0}%</span>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden flex bg-gray-100">
              <div
                className="bg-emerald-500 h-full transition-all"
                style={{ width: `${Math.min(100, cycle.successRate ?? 0)}%` }}
              />
              <div
                className="bg-rose-400 h-full transition-all"
                style={{ width: `${Math.min(100, failRate ?? 0)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ─── Détail des classes de ce cycle ─── */}
      <div className="p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <h4 className="font-display font-bold text-xs uppercase tracking-wider text-slate">
            Classes du {cycle.label} ({classes.length} salle{classes.length > 1 ? "s" : ""} de classe)
          </h4>
        </div>

        {classes.length === 0 ? (
          <p className="text-xs text-slate italic py-3 text-center">Aucune classe trouvée pour ce cycle.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line/70">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-gray-100/80 border-b border-line text-slate font-semibold uppercase text-[10px]">
                  <th className="px-3 py-2.5">Classe</th>
                  <th className="px-3 py-2.5 text-center">Effectif</th>
                  <th className="px-3 py-2.5 text-center">Notés</th>
                  <th className="px-3 py-2.5 text-right">Taux Réussite</th>
                  <th className="px-3 py-2.5 text-right">Taux Échec</th>
                  <th className="px-3 py-2.5 text-right">Moyenne / 20</th>
                  <th className="px-3 py-2.5">Major de Classe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 bg-white">
                {classes.map((cls) => {
                  const isClsPass = (cls.successRate ?? 0) >= 50;
                  const clsFail = cls.failureRate ?? (cls.successRate != null ? Number((100 - cls.successRate).toFixed(2)) : null);

                  return (
                    <tr key={cls.classId} className="hover:bg-paper/80 transition">
                      <td className="px-3 py-2.5 font-bold text-ink text-sm">
                        {cls.className}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-slate">
                        {cls.totalStudents}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-semibold text-ink">
                        {cls.rankedCount}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold">
                        <span
                          className={`cursor-help ${isClsPass ? "text-emerald-700" : "text-amber-700"}`}
                          title={`Valeur exacte : ${cls.successRate}%`}
                        >
                          {cls.successRate != null ? `${cls.successRate.toFixed(2)}%` : "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-rose-600">
                        <span
                          className="cursor-help"
                          title={`Valeur exacte : ${clsFail}%`}
                        >
                          {clsFail != null ? `${clsFail.toFixed(2)}%` : "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-ink">
                        <span
                          className={`cursor-help ${Number(cls.classAverage ?? 0) >= 10 ? "text-ink" : "text-rose-700"}`}
                          title={`Valeur exacte : ${cls.classAverage}`}
                        >
                          {cls.classAverageDisplay} / 20
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate truncate max-w-[200px]" title={cls.topStudent ? `${cls.topStudent.name} (${cls.topStudent.display})` : "—"}>
                        {cls.topStudent ? (
                          <span>
                            <strong className="text-ink">{cls.topStudent.name}</strong>{" "}
                            <span className="text-emerald-700 font-mono font-bold">({cls.topStudent.display})</span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}


export const GlobalStatsPage: React.FC<GlobalStatsPageProps> = ({ userRole }) => {
  const [selectedDivision, setSelectedDivision] = useSelectionPersistence<"all" | "college" | "primaire">(
    "globalStatsDivision",
    "all"
  );
  const [periodType, setPeriodType] = useSelectionPersistence<"sequence" | "term" | "annual">(
    "globalStatsPeriodType",
    "sequence"
  );

  const [terms, setTerms] = useState<TermRecord[]>([]);
  const [sequences, setSequences] = useState<SequenceRecord[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useSelectionPersistence<string>(
    "globalStatsPeriodId",
    ""
  );

  const [statsData, setStatsData] = useState<GlobalExamStatsData | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingStats, setLoadingStats] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Filtres pour le tableau du classement général complet
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilterClass, setSelectedFilterClass] = useState("all");
  const [selectedFilterGender, setSelectedFilterGender] = useState<"all" | "M" | "F">("all");

  const isAuthorized = userRole === "principal" || userRole === "directeur_etudes";

  // Initialisation des listes de périodes
  useEffect(() => {
    let isMounted = true;
    async function initPeriods() {
      try {
        setLoadingInit(true);
        const [seqRes, termRes] = await Promise.all([listSequences(), listTerms()]);
        if (!isMounted) return;
        setSequences(seqRes);
        setTerms(termRes);
        if (!selectedPeriodId) {
          if (periodType === "sequence" && seqRes.length > 0) setSelectedPeriodId(seqRes[0].id);
          else if (periodType === "term" && termRes.length > 0) setSelectedPeriodId(termRes[0].id);
          else if (periodType === "annual") setSelectedPeriodId("annual");
        }
      } catch (err: any) {
        if (isMounted) setError(err?.message || "Erreur lors du chargement des périodes.");
      } finally {
        if (isMounted) setLoadingInit(false);
      }
    }
    initPeriods();
    return () => { isMounted = false; };
  }, []);

  const currentPeriodLabel = useMemo(() => {
    if (periodType === "annual") return "Bilan Annuel";
    if (periodType === "term") return terms.find((t) => t.id === selectedPeriodId)?.label || "Trimestre";
    return sequences.find((s) => s.id === selectedPeriodId)?.label || "Séquence";
  }, [periodType, selectedPeriodId, terms, sequences]);

  const loadStats = useCallback(async () => {
    if (!selectedPeriodId) return;
    setLoadingStats(true);
    setError(null);
    try {
      const data = await fetchGlobalExamStats({
        periodType,
        periodId: selectedPeriodId,
        periodLabel: currentPeriodLabel,
        divisionFilter: selectedDivision,
      });
      setStatsData(data);
    } catch (err: any) {
      console.error("Erreur calcul stats globales:", err);
      setError(err?.message || "Erreur lors du calcul des statistiques globales.");
    } finally {
      setLoadingStats(false);
    }
  }, [periodType, selectedPeriodId, currentPeriodLabel, selectedDivision]);

  useEffect(() => {
    if (!loadingInit && selectedPeriodId) loadStats();
  }, [loadStats, loadingInit, selectedPeriodId]);

  const handlePeriodTypeChange = (newType: "sequence" | "term" | "annual") => {
    setPeriodType(newType);
    if (newType === "sequence" && sequences.length > 0) setSelectedPeriodId(sequences[0].id);
    else if (newType === "term" && terms.length > 0) setSelectedPeriodId(terms[0].id);
    else setSelectedPeriodId("annual");
  };

  const handleExportPdf = async () => {
    if (!statsData) return;
    setExportingPdf(true);
    setError(null);
    try {
      const pdfBytes = await generateGlobalExamStatsPdf({
        statsData,
        periodLabel: statsData.periodLabel,
        divisionLabel:
          selectedDivision === "college"
            ? "Collège"
            : selectedDivision === "primaire"
            ? "Primaire"
            : "Ensemble de l'Établissement",
      });
      const blob = new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `Bilan_Statistiques_Globales_${statsData.periodLabel.replace(/\s+/g, "_")}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      setError(err?.message || "Erreur génération PDF.");
    } finally {
      setExportingPdf(false);
    }
  };

  const filteredStudents = useMemo(() => {
    if (!statsData) return [];
    return statsData.allRankedStudents.filter((st) => {
      if (selectedFilterGender !== "all" && st.gender !== selectedFilterGender) return false;
      if (selectedFilterClass !== "all" && st.classId !== selectedFilterClass) return false;
      if (searchQuery.trim() !== "") {
        const q = searchQuery.toLowerCase();
        if (!st.fullName.toLowerCase().includes(q) &&
          !st.matricule.toLowerCase().includes(q) &&
          !st.className.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [statsData, selectedFilterGender, selectedFilterClass, searchQuery]);

  const chartData = useMemo(() => {
    if (!statsData) return [];
    return statsData.distribution.map((d) => {
      const pct = statsData.stats.totalRanked > 0
        ? ((d.count / statsData.stats.totalRanked) * 100).toFixed(1)
        : "0";
      return { name: d.range, count: d.count, percent: pct, label: d.label };
    });
  }, [statsData]);

  if (!isAuthorized) {
    return (
      <div className="p-6">
        <h1 className="font-display text-2xl font-bold text-ink mb-4">Statistiques Globales</h1>
        <div className="p-4 bg-rose-50 border border-rose-200 rounded text-rose-700 font-medium text-sm">
          Accès restreint. Seuls le Principal et le Directeur des Études peuvent consulter les statistiques globales.
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-ink/10 text-ink">
              Évaluations & Examens
            </span>
            <span className="text-xs text-slate">• Bilan Établissement</span>
          </div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-ink mt-1">
            Statistiques Globales
          </h1>
          <p className="text-xs text-slate mt-1 max-w-2xl leading-relaxed">
            Synthèse académique : effectifs Filles/Garçons par division, taux de réussite par cycle pédagogique,
            palmarès, classement général et répartition des moyennes.
          </p>
        </div>
        {statsData && statsData.stats.totalStudents > 0 && (
          <button
            type="button"
            id="btn-export-global-stats-pdf"
            onClick={handleExportPdf}
            disabled={exportingPdf || loadingStats}
            className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 bg-ink hover:bg-ink/90 text-white rounded text-xs font-semibold transition shadow-sm disabled:opacity-50"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            {exportingPdf ? "Génération..." : "Télécharger Bilan PDF"}
          </button>
        )}
      </div>

      {/* Filtres */}
      <div className="p-4 bg-white border border-line rounded shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <div>
          <label className="block text-xs font-semibold text-slate uppercase mb-1">Type de Période</label>
          <div className="flex gap-1 p-1 bg-paper border border-line rounded">
            {(["sequence", "term", "annual"] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => handlePeriodTypeChange(type)}
                className={`flex-1 px-2 py-1.5 rounded text-xs font-medium transition ${
                  periodType === type ? "bg-ink text-white font-semibold" : "text-slate hover:bg-line/40"
                }`}
              >
                {type === "sequence" ? "Séquence" : type === "term" ? "Trimestre" : "Annuel"}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate uppercase mb-1">Période d'évaluation</label>
          {periodType === "annual" ? (
            <div className="px-3 py-2 border border-line rounded text-sm bg-gray-50 text-ink font-semibold">
              Bilan Annuel Complet
            </div>
          ) : (
            <select
              id="select-global-period"
              value={selectedPeriodId}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
              className="w-full px-3 py-2 border border-line rounded text-sm bg-white focus:outline-none focus:ring-1 focus:ring-ink font-medium"
              disabled={loadingInit || loadingStats}
            >
              {(periodType === "sequence" ? sequences : terms).map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded text-sm text-rose-700 font-medium">{error}</div>
      )}

      {loadingStats ? (
        <div className="py-20 text-center">
          <div className="inline-block animate-spin w-8 h-8 border-[3px] border-ink border-t-transparent rounded-full mb-3" />
          <p className="text-sm font-medium text-slate">Compilation des statistiques en cours…</p>
        </div>
      ) : !statsData || statsData.stats.totalStudents === 0 ? (
        <div className="py-16 border border-line rounded bg-white text-center">
          <p className="text-sm text-slate font-medium">Aucune donnée pour cette période.</p>
        </div>
      ) : (
        <div className="space-y-6">

          {/* ─── 1. TAUX DE RÉUSSITE ET D'ÉCHEC PAR CYCLE (PREMIER & DEUXIÈME CYCLE) ─── */}
          {statsData.cycleBreakdown.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-violet-600" />
                  <h3 className="font-display font-bold text-base text-ink uppercase tracking-wide">
                    Taux de Réussite et d'Échec par Cycle
                  </h3>
                </div>
                <span className="text-xs text-slate font-medium">
                  Premier Cycle (6ème à 3ème) • Deuxième Cycle (2nde à 1ère)
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {statsData.cycleBreakdown.map((cycle) => {
                  const is1er =
                    cycle.label.includes("Premier") ||
                    cycle.label.includes("1er") ||
                    cycle.label.includes("6");
                  const scheme = is1er ? "violet" : "amber";
                  const subTitle = is1er
                    ? "Classes de 6ème, 5ème, 4ème, 3ème"
                    : "Classes de 2nde, 1ère";

                  return (
                    <CycleSection
                      key={cycle.label}
                      cycle={cycle}
                      colorScheme={scheme}
                      subTitle={subTitle}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* ─── 2. Métriques Globales Épurées (4 KPI Cards) ───────────────── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">

            {/* KPI 1 : Effectif & Mixité */}
            <div className="p-4 bg-white border border-line rounded-lg shadow-sm">
              <span className="text-[11px] font-semibold text-slate uppercase block mb-1">Effectif Total</span>
              <div className="flex items-baseline gap-1.5 mb-2">
                <span className="text-2xl font-bold font-mono text-ink">{statsData.stats.totalStudents}</span>
                <span className="text-xs text-slate">élèves</span>
              </div>
              <div className="pt-2 border-t border-line/60 space-y-1.5 text-xs">
                <div className="flex justify-between font-medium">
                  <span className="text-pink-700 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-pink-500" /> Filles :
                  </span>
                  <span className="font-bold font-mono text-ink">
                    {statsData.stats.totalGirls} <span className="text-slate font-normal">({statsData.stats.girlsPercent}%)</span>
                  </span>
                </div>
                <div className="flex justify-between font-medium">
                  <span className="text-blue-700 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500" /> Garçons :
                  </span>
                  <span className="font-bold font-mono text-ink">
                    {statsData.stats.totalBoys} <span className="text-slate font-normal">({statsData.stats.boysPercent}%)</span>
                  </span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden flex mt-1">
                  <div className="bg-pink-400 h-full" style={{ width: `${statsData.stats.girlsPercent}%` }} />
                  <div className="bg-blue-400 h-full" style={{ width: `${statsData.stats.boysPercent}%` }} />
                </div>
              </div>
            </div>

            {/* KPI 2 : Taux Réussite Global */}
            <div className="p-4 bg-white border border-line rounded-lg shadow-sm">
              <span className="text-[11px] font-semibold text-slate uppercase block mb-1">Taux de Réussite Global</span>
              <div className="flex items-baseline gap-2 mb-2">
                <span
                  className={`text-2xl font-bold font-mono cursor-help ${(statsData.stats.successRate ?? 0) >= 50 ? "text-emerald-700" : "text-amber-700"}`}
                  title={`Valeur exacte : ${statsData.stats.successRate}%`}
                >
                  {statsData.stats.successRate != null ? `${statsData.stats.successRate.toFixed(2)}%` : "—"}
                </span>
                {statsData.stats.successRate != null && (
                  <span className="text-[11px] font-semibold text-rose-600">
                    Échec : {(100 - statsData.stats.successRate).toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="pt-2 border-t border-line/60 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate">
                  <span>Admis (≥10/20) :</span>
                  <span className="font-bold font-mono text-emerald-700">{statsData.stats.successCount}</span>
                </div>
                <div className="flex justify-between text-slate">
                  <span>Non admis :</span>
                  <span className="font-bold font-mono text-rose-600">
                    {Math.max(0, statsData.stats.totalRanked - statsData.stats.successCount)}
                  </span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden mt-1">
                  <div
                    className="bg-emerald-600 h-full rounded-full"
                    style={{ width: `${Math.min(100, statsData.stats.successRate ?? 0)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* KPI 3 : Moyenne École */}
            <div className="p-4 bg-white border border-line rounded-lg shadow-sm">
              <span className="text-[11px] font-semibold text-slate uppercase block mb-1">Moyenne École</span>
              <div className="flex items-baseline gap-1 mb-2">
                <span
                  className="text-2xl font-bold font-mono text-ink cursor-help"
                  title={`Valeur exacte : ${statsData.stats.overallAverage}`}
                >
                  {statsData.stats.overallAverageDisplay}
                </span>
                <span className="text-xs text-slate">/ 20</span>
              </div>
              <div className="pt-2 border-t border-line/60 space-y-1 text-xs">
                <div className="flex justify-between text-slate">
                  <span>Plus haute note :</span>
                  <span className="font-bold font-mono text-emerald-700">{statsData.stats.maxAverageDisplay}/20</span>
                </div>
                <div className="flex justify-between text-slate">
                  <span>Plus basse note :</span>
                  <span className="font-bold font-mono text-rose-700">{statsData.stats.minAverageDisplay}/20</span>
                </div>
                <div className="flex justify-between text-[10px] text-slate border-t border-line/40 pt-1">
                  <span>Classes évaluées :</span>
                  <span className="font-semibold text-ink">{statsData.classesBreakdown.length}</span>
                </div>
              </div>
            </div>

            {/* KPI 4 : Major de l'Établissement */}
            <div className="p-4 bg-white border border-line rounded-lg shadow-sm">
              <span className="text-[11px] font-semibold text-slate uppercase block mb-1">Major Établissement</span>
              <div className="flex items-baseline gap-1.5 mb-2">
                <span
                  className="text-2xl font-bold font-mono text-emerald-700 cursor-help"
                  title={`Valeur exacte : ${statsData.stats.maxAverage}`}
                >
                  {statsData.stats.maxAverageDisplay}
                </span>
                <span className="text-xs text-slate">/ 20</span>
              </div>
              <div className="pt-2 border-t border-line/60 space-y-1 text-xs">
                {statsData.top5[0] ? (
                  <>
                    <div className="font-bold text-ink truncate" title={statsData.top5[0].fullName}>
                      🥇 {statsData.top5[0].fullName}
                    </div>
                    <div className="text-slate flex justify-between">
                      <span>Classe :</span>
                      <span className="font-semibold text-ink">{statsData.top5[0].className}</span>
                    </div>
                    <div className="text-[10px] text-slate border-t border-line/40 pt-1">
                      Matricule : {statsData.top5[0].matricule || "—"}
                    </div>
                  </>
                ) : (
                  <div className="text-slate">Aucun classé</div>
                )}
              </div>
            </div>
          </div>


          {/* ─── Palmarès : Top 5 & 5 Derniers ─────────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top 5 */}
            <div className="bg-white border border-line rounded shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-amber-50/60 border-b border-line flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  <h3 className="font-display font-bold text-sm text-ink uppercase tracking-wide">Top 5 — Excellence</h3>
                </div>
                <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">Major(s)</span>
              </div>
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-line text-slate font-semibold uppercase text-[10px]">
                    <th className="px-3 py-2 w-12 text-center">Rang</th>
                    <th className="px-3 py-2">Élève</th>
                    <th className="px-3 py-2 w-12 text-center">Sexe</th>
                    <th className="px-3 py-2">Classe</th>
                    <th className="px-3 py-2 text-right">Moy.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {statsData.top5.length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-4 text-center text-slate">Aucun.</td></tr>
                  ) : statsData.top5.map((st) => (
                    <tr key={st.studentId} className="hover:bg-amber-50/40 transition">
                      <td className="px-3 py-2 text-center font-bold">
                        {st.schoolRank === 1 ? "🥇" : st.schoolRank === 2 ? "🥈" : st.schoolRank === 3 ? "🥉" : `${st.schoolRank}e`}
                      </td>
                      <td className="px-3 py-2 font-bold text-ink">
                        {st.fullName}
                        <span className="block text-[10px] font-mono text-slate font-normal">{st.matricule}</span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${st.gender === "F" ? "bg-pink-100 text-pink-700" : "bg-blue-100 text-blue-700"}`}>
                          {st.gender}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate">{st.className}</td>
                      <td
                        className="px-3 py-2 text-right font-mono font-bold text-emerald-700 cursor-help"
                        title={`Valeur exacte : ${st.average}`}
                      >
                        {st.averageDisplay}/20
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 5 Derniers */}
            <div className="bg-white border border-line rounded shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-rose-50/60 border-b border-line flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                  <h3 className="font-display font-bold text-sm text-ink uppercase tracking-wide">5 Derniers — Suivi Péda.</h3>
                </div>
                <span className="text-[11px] font-bold text-rose-800 bg-rose-100 px-2 py-0.5 rounded">Soutien requis</span>
              </div>
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-line text-slate font-semibold uppercase text-[10px]">
                    <th className="px-3 py-2 w-12 text-center">Rang</th>
                    <th className="px-3 py-2">Élève</th>
                    <th className="px-3 py-2 w-12 text-center">Sexe</th>
                    <th className="px-3 py-2">Classe</th>
                    <th className="px-3 py-2 text-right">Moy.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {statsData.bottom5.length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-4 text-center text-slate">Aucun.</td></tr>
                  ) : statsData.bottom5.map((st) => (
                    <tr key={st.studentId} className="hover:bg-rose-50/40 transition">
                      <td className="px-3 py-2 text-center font-bold text-slate">{st.schoolRank}e</td>
                      <td className="px-3 py-2 font-bold text-ink">
                        {st.fullName}
                        <span className="block text-[10px] font-mono text-slate font-normal">{st.matricule}</span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${st.gender === "F" ? "bg-pink-100 text-pink-700" : "bg-blue-100 text-blue-700"}`}>
                          {st.gender}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate">{st.className}</td>
                      <td
                        className="px-3 py-2 text-right font-mono font-bold text-rose-700 cursor-help"
                        title={`Valeur exacte : ${st.average}`}
                      >
                        {st.averageDisplay}/20
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ─── Courbe des fréquences ───────────────────────────────── */}
          <div className="p-4 md:p-5 bg-white border border-line rounded shadow-sm">
            <div className="mb-3">
              <h3 className="font-display font-bold text-sm text-ink uppercase tracking-wide">
                Répartition des Moyennes — Courbe des Fréquences
              </h3>
              <p className="text-xs text-slate">Survol pour les effectifs détaillés.</p>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 15, right: 20, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="globalCurveGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#150A5E" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#150A5E" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="name" stroke="#5B6B82" fontSize={11} tickLine={false} axisLine={{ stroke: "#CBD5E1" }} />
                  <YAxis stroke="#5B6B82" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="bg-ink text-white text-xs p-2.5 rounded shadow-lg">
                            <p className="font-bold">{d.label} ({d.name})</p>
                            <p className="text-emerald-300 font-mono mt-0.5">
                              {d.count} élève{d.count > 1 ? "s" : ""} — {d.percent}%
                            </p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area
                    type="linear"
                    dataKey="count"
                    stroke="#150A5E"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#globalCurveGrad)"
                    dot={{ r: 4, fill: "#150A5E", stroke: "#FFFFFF", strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: "#0D9488", stroke: "#FFFFFF", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 mt-3 pt-3 border-t border-line/60">
              {statsData.distribution.map((cat, idx) => {
                const pct = statsData.stats.totalRanked > 0
                  ? ((cat.count / statsData.stats.totalRanked) * 100).toFixed(1)
                  : "0";
                return (
                  <div key={idx} className="p-2 bg-paper/60 rounded border border-line text-center" title={`${cat.label} : ${cat.count} élèves (${((cat.count / statsData.stats.totalRanked) * 100).toFixed(3)}%)`}>
                    <span className="block text-[10px] font-semibold text-slate uppercase leading-tight">{cat.range}</span>
                    <span className="block text-xs text-slate/70 leading-tight">{cat.label}</span>
                    <span className="block text-sm font-bold font-mono text-ink mt-0.5">{cat.count}</span>
                    <span className="block text-[10px] text-slate">{pct}%</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ─── Bilan par classe ──────────────────────────────────── */}
          <div className="bg-white border border-line rounded shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-gray-50 border-b border-line flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-sm text-ink uppercase tracking-wide">Bilan par Classe</h3>
                <p className="text-xs text-slate">Filles & Garçons, moyennes, taux de réussite et major.</p>
              </div>
              <span className="text-xs text-slate">{statsData.classesBreakdown.length} classe{statsData.classesBreakdown.length > 1 ? "s" : ""}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-gray-100/70 border-b border-line text-slate font-semibold uppercase text-[10px]">
                    <th className="px-3 py-2.5 w-8 text-center">N°</th>
                    <th className="px-3 py-2.5">Classe</th>
                    <th className="px-3 py-2.5 text-center">Total</th>
                    <th className="px-3 py-2.5 text-center text-pink-700">F</th>
                    <th className="px-3 py-2.5 text-center text-blue-700">G</th>
                    <th className="px-3 py-2.5 text-center">Notés</th>
                    <th className="px-3 py-2.5 text-right">Moy.</th>
                    <th className="px-3 py-2.5 text-right">Réussite</th>
                    <th className="px-3 py-2.5">Major de Classe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {statsData.classesBreakdown.map((cls, idx) => (
                    <tr key={cls.classId} className="hover:bg-paper/80 transition">
                      <td className="px-3 py-2 text-center text-slate font-mono text-[10px]">{idx + 1}</td>
                      <td className="px-3 py-2 font-bold text-ink">{cls.className}</td>
                      <td className="px-3 py-2 text-center font-mono font-semibold">{cls.totalStudents}</td>
                      <td className="px-3 py-2 text-center font-mono font-bold text-pink-700 bg-pink-50/30">{cls.totalGirls}</td>
                      <td className="px-3 py-2 text-center font-mono font-bold text-blue-700 bg-blue-50/30">{cls.totalBoys}</td>
                      <td className="px-3 py-2 text-center font-mono text-slate">{cls.rankedCount}</td>
                      <td
                        className="px-3 py-2 text-right font-mono font-bold text-ink cursor-help"
                        title={`Valeur exacte : ${cls.classAverage}`}
                      >
                        {cls.classAverageDisplay}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-bold cursor-help ${
                            (cls.successRate ?? 0) >= 50 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                          }`}
                          title={`Valeur exacte : ${cls.successRate}%`}
                        >
                          {cls.successRate != null ? `${cls.successRate.toFixed(2)}%` : "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate">
                        {cls.topStudent ? (
                          <span className="font-semibold text-ink">{cls.topStudent.name}{" "}
                            <span className="font-mono text-emerald-700">({cls.topStudent.display})</span>
                          </span>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-gray-100 border-t-2 border-line text-ink font-bold text-xs">
                    <td colSpan={2} className="px-3 py-2.5 uppercase text-sm">Total Établissement</td>
                    <td className="px-3 py-2.5 text-center font-mono">{statsData.stats.totalStudents}</td>
                    <td className="px-3 py-2.5 text-center font-mono text-pink-700">{statsData.stats.totalGirls}</td>
                    <td className="px-3 py-2.5 text-center font-mono text-blue-700">{statsData.stats.totalBoys}</td>
                    <td className="px-3 py-2.5 text-center font-mono">{statsData.stats.totalRanked}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{statsData.stats.overallAverageDisplay}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-800">
                      {statsData.stats.successRate != null ? `${statsData.stats.successRate.toFixed(2)}%` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-xs font-normal text-slate">
                      Major : {statsData.top5[0]?.fullName || "—"} ({statsData.stats.maxAverageDisplay}/20)
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* ─── Classement Général ──────────────────────────────── */}
          <div className="bg-white border border-line rounded shadow-sm overflow-hidden">
            <div className="p-4 bg-gray-50 border-b border-line flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-sm text-ink uppercase tracking-wide">
                  Classement Général ({filteredStudents.length} élèves affichés)
                </h3>
                <p className="text-xs text-slate">Survol sur les moyennes pour la valeur exacte.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Rechercher…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="px-2.5 py-1.5 border border-line rounded text-xs bg-white focus:outline-none focus:ring-1 focus:ring-ink w-40"
                />
                <select
                  value={selectedFilterClass}
                  onChange={(e) => setSelectedFilterClass(e.target.value)}
                  className="px-2.5 py-1.5 border border-line rounded text-xs bg-white focus:outline-none focus:ring-1 focus:ring-ink"
                >
                  <option value="all">Toutes les classes</option>
                  {statsData.classesBreakdown.map((c) => (
                    <option key={c.classId} value={c.classId}>{c.className}</option>
                  ))}
                </select>
                <div className="flex border border-line rounded overflow-hidden text-xs">
                  {(["all", "F", "M"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setSelectedFilterGender(g)}
                      className={`px-2.5 py-1 transition ${
                        selectedFilterGender === g
                          ? g === "F" ? "bg-pink-600 text-white font-bold"
                            : g === "M" ? "bg-blue-600 text-white font-bold"
                            : "bg-ink text-white font-bold"
                          : g === "F" ? "bg-white text-pink-700 hover:bg-paper"
                            : g === "M" ? "bg-white text-blue-700 hover:bg-paper"
                            : "bg-white text-slate hover:bg-paper"
                      }`}
                    >
                      {g === "all" ? "Tous" : g === "F" ? "Filles" : "Garçons"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto max-h-[480px]">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-gray-100 z-10 border-b border-line text-slate font-semibold uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2 w-16 text-center">Rang</th>
                    <th className="px-3 py-2 w-14 text-center">Cl.</th>
                    <th className="px-3 py-2 w-24">Matricule</th>
                    <th className="px-3 py-2">Nom et Prénoms</th>
                    <th className="px-3 py-2 w-10 text-center">Sx</th>
                    <th className="px-3 py-2">Classe</th>
                    <th className="px-3 py-2 text-right">Moy./20</th>
                    <th className="px-3 py-2 text-center w-20">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {filteredStudents.length === 0 ? (
                    <tr><td colSpan={8} className="px-3 py-6 text-center text-slate font-medium">Aucun élève trouvé.</td></tr>
                  ) : filteredStudents.map((st) => {
                    const isPassing = (st.average ?? 0) >= 10;
                    return (
                      <tr key={st.studentId} className="hover:bg-paper/70 transition">
                        <td className="px-3 py-2 text-center font-bold font-mono">
                          {st.schoolRank === 1 ? "🥇1er" : st.schoolRank === 2 ? "🥈2e" : st.schoolRank === 3 ? "🥉3e" : `${st.schoolRank}e`}
                        </td>
                        <td className="px-3 py-2 text-center font-mono text-slate">{st.classRank ? `${st.classRank}e` : "—"}</td>
                        <td className="px-3 py-2 font-mono text-slate">{st.matricule}</td>
                        <td className="px-3 py-2 font-bold text-ink">{st.fullName}</td>
                        <td className="px-3 py-2 text-center">
                          <span className={`px-1 py-0.5 rounded text-[10px] font-bold ${st.gender === "F" ? "bg-pink-100 text-pink-700" : "bg-blue-100 text-blue-700"}`}>
                            {st.gender}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate">{st.className}</td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-bold cursor-help ${isPassing ? "text-emerald-700" : "text-rose-700"}`}
                          title={`Valeur exacte : ${st.average}`}
                        >
                          {st.averageDisplay}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${isPassing ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                            {isPassing ? "Admis" : "Échoué"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GlobalStatsPage;
