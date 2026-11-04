import { listClasses, ClassRecord } from "../api/classes";
import { generateClassReport, ClassReportData, StudentReportRow, ReportDistributionCategory } from "./classReportService";

export interface RankedSchoolStudent {
  schoolRank: number;
  classRank: number | null;
  studentId: string;
  matricule: string;
  firstName: string;
  lastName: string;
  fullName: string;
  gender: "M" | "F";
  classId: string;
  className: string;
  average: number | null;
  averageDisplay: string;
  isRanked: boolean;
}

export interface ClassBreakdownStats {
  classId: string;
  className: string;
  level: string;
  cycle: string;
  divisionName?: string;
  totalStudents: number;
  totalBoys: number;
  totalGirls: number;
  rankedCount: number;
  classAverage: number | null;
  classAverageDisplay: string;
  successRate: number | null;
  failureRate: number | null;
  topStudent: {
    name: string;
    gender: "M" | "F";
    average: number | null;
    display: string;
  } | null;
  lowestStudent: {
    name: string;
    gender: "M" | "F";
    average: number | null;
    display: string;
  } | null;
}

/** Stats pour une division (Collège ou Primaire) ou un cycle pédagogique */
export interface DivisionStats {
  label: string;
  totalStudents: number;
  totalBoys: number;
  totalGirls: number;
  totalRanked: number;
  successCount: number;
  successRate: number | null;
  failureRate: number | null;
  boysSuccessRate: number | null;
  girlsSuccessRate: number | null;
  average: number | null;
  averageDisplay: string;
  boysAverage: number | null;
  boysAverageDisplay: string;
  girlsAverage: number | null;
  girlsAverageDisplay: string;
  classes?: ClassBreakdownStats[];
}

export interface GlobalExamStatsData {
  periodType: "sequence" | "term" | "annual" | "month";
  periodId: string;
  periodLabel: string;
  schoolYearLabel?: string;
  divisionFilter: "all" | "college" | "primaire";
  stats: {
    totalStudents: number;
    totalBoys: number;
    totalGirls: number;
    boysPercent: number;
    girlsPercent: number;
    totalRanked: number;
    totalUnranked: number;
    overallAverage: number | null;
    overallAverageDisplay: string;
    boysAverage: number | null;
    boysAverageDisplay: string;
    girlsAverage: number | null;
    girlsAverageDisplay: string;
    successCount: number;
    successRate: number | null;
    boysSuccessRate: number | null;
    girlsSuccessRate: number | null;
    maxAverage: number | null;
    maxAverageDisplay: string;
    minAverage: number | null;
    minAverageDisplay: string;
  };
  /** Répartition par division : Collège vs Primaire (filles/garçons/taux séparés) */
  divisionBreakdown: {
    college: DivisionStats;
    primaire: DivisionStats;
  };
  /** Répartition par cycle pédagogique */
  cycleBreakdown: DivisionStats[];
  top5: RankedSchoolStudent[];
  bottom5: RankedSchoolStudent[];
  allRankedStudents: RankedSchoolStudent[];
  classesBreakdown: ClassBreakdownStats[];
  distribution: ReportDistributionCategory[];
}

export interface FetchGlobalExamStatsOptions {
  periodType: "sequence" | "term" | "annual" | "month";
  periodId: string;
  periodLabel: string;
  divisionFilter?: "all" | "college" | "primaire";
  schoolYearLabel?: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Identifie si une classe appartient à la Maternelle / Préscolaire */
export function isMaternalClass(cls: ClassRecord): boolean {
  const divName = ((cls as any).divisions?.nom || "").toLowerCase();
  const rawCombined = `${cls.level || ""} ${cls.name || ""}`.toLowerCase();
  const normCombined = `${cls.level || ""} ${cls.name || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  return (
    divName.includes("matern") ||
    divName.includes("prescol") ||
    divName.includes("creche") ||
    divName.includes("garderie") ||
    rawCombined.includes("matern") ||
    rawCombined.includes("prescol") ||
    rawCombined.includes("creche") ||
    rawCombined.includes("garderie") ||
    normCombined.includes("petite section") ||
    normCombined.includes("moyenne section") ||
    normCombined.includes("grande section") ||
    normCombined.includes("toute petite section") ||
    /\b(tps|ps|ms|gs)\b/i.test(cls.name || "") ||
    /\b(tps|ps|ms|gs)\b/i.test(cls.level || "")
  );
}

/** Identifie si une classe appartient au Primaire */
export function isPrimaryClass(cls: ClassRecord): boolean {
  const divName = ((cls as any).divisions?.nom || "").toLowerCase();
  const combined = `${cls.level || ""} ${cls.name || ""}`.toUpperCase();
  return (
    divName.includes("primaire") ||
    divName.includes("primary") ||
    combined.includes("SIL") ||
    combined.includes("CP") ||
    combined.includes("CE") ||
    combined.includes("CM")
  );
}

/** Retourne le cycle pédagogique de la classe : Premier Cycle (6ème à 3ème) ou Deuxième Cycle (2nde à 1ère) */
export function getPedagogicalCycle(
  cls: ClassRecord
): "Premier Cycle (6ème à 3ème)" | "Deuxième Cycle (2nde à 1ère)" | null {
  // 1. Exclure immédiatement la Maternelle et le Primaire
  if (isMaternalClass(cls) || isPrimaryClass(cls)) {
    return null;
  }

  const norm = (str: string) =>
    (str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

  const l = norm(cls.level || "");
  const n = norm(cls.name || "");
  const combined = `${l} ${n}`;

  // 1er Cycle : 6ème, 5ème, 4ème, 3ème
  const match1er = (s: string) =>
    s.startsWith("6") ||
    s.startsWith("5") ||
    s.startsWith("4") ||
    s.startsWith("3") ||
    s.includes("6EME") ||
    s.includes("5EME") ||
    s.includes("4EME") ||
    s.includes("3EME") ||
    s.includes("SIXIEME") ||
    s.includes("CINQUIEME") ||
    s.includes("QUATRIEME") ||
    s.includes("TROISIEME");

  if (match1er(l) || match1er(n)) {
    return "Premier Cycle (6ème à 3ème)";
  }

  // 2ème Cycle : 2nde, 1ère, Terminale (Attention : ne pas confondre avec 1ère section / PS !)
  const match2nd = (s: string) =>
    s.startsWith("2N") ||
    s.startsWith("2ND") ||
    s.startsWith("2NDE") ||
    s.startsWith("SEC") ||
    s.startsWith("1ERE") ||
    s.startsWith("1ER") ||
    s.startsWith("TLE") ||
    s.startsWith("TERM") ||
    s.includes("2NDE") ||
    s.includes("1ERE") ||
    s.includes("SECONDE") ||
    s.includes("PREMIERE") ||
    s.includes("TERMINALE") ||
    // Regex pour 2nde A, 2nde C, 1ère A, 1ère D, Tle A...
    /^2[A-Z0-9]/.test(s) ||
    /^1[A-Z0-9]/.test(s);

  if (match2nd(l) || match2nd(n)) {
    return "Deuxième Cycle (2nde à 1ère)";
  }

  // Fallback direct si présence claire de chiffres de cycle
  if (/[6543]/.test(combined)) {
    return "Premier Cycle (6ème à 3ème)";
  }
  if (/2NDE|1ERE|SECONDE|PREMIERE|TERMINALE|TLE|TERM/.test(combined)) {
    return "Deuxième Cycle (2nde à 1ère)";
  }

  // Toute autre classe (maternelle, etc.) ne va PAS au deuxième cycle
  return null;
}

/** Calcule une DivisionStats à partir d'un ensemble d'élèves classés */
function computeDivisionStats(
  label: string,
  rankedStudents: RankedSchoolStudent[],
  totalStudentsInDiv: number,
  totalBoysInDiv: number,
  totalGirlsInDiv: number,
  totalRankedInDiv: number
): DivisionStats {
  const avgs = rankedStudents.map((s) => s.average as number);
  const successCount = avgs.filter((v) => v >= 10).length;
  const successRate = avgs.length > 0 ? (successCount / avgs.length) * 100 : null;

  const boys = rankedStudents.filter((s) => s.gender === "M");
  const girls = rankedStudents.filter((s) => s.gender === "F");

  const boysAvgs = boys.map((s) => s.average as number);
  const girlsAvgs = girls.map((s) => s.average as number);

  const boysSuccessCount = boysAvgs.filter((v) => v >= 10).length;
  const girlsSuccessCount = girlsAvgs.filter((v) => v >= 10).length;
  const boysSuccessRate = boysAvgs.length > 0 ? (boysSuccessCount / boysAvgs.length) * 100 : null;
  const girlsSuccessRate = girlsAvgs.length > 0 ? (girlsSuccessCount / girlsAvgs.length) * 100 : null;

  const average = avgs.length > 0 ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null;
  const boysAverage = boysAvgs.length > 0 ? boysAvgs.reduce((a, b) => a + b, 0) / boysAvgs.length : null;
  const girlsAverage = girlsAvgs.length > 0 ? girlsAvgs.reduce((a, b) => a + b, 0) / girlsAvgs.length : null;

  return {
    label,
    totalStudents: totalStudentsInDiv,
    totalBoys: totalBoysInDiv,
    totalGirls: totalGirlsInDiv,
    totalRanked: totalRankedInDiv,
    successCount,
    successRate,
    failureRate: successRate !== null ? Math.round((100 - successRate) * 100) / 100 : null,
    boysSuccessRate,
    girlsSuccessRate,
    average,
    averageDisplay: average !== null ? average.toFixed(2) : "NC",
    boysAverage,
    boysAverageDisplay: boysAverage !== null ? boysAverage.toFixed(2) : "NC",
    girlsAverage,
    girlsAverageDisplay: girlsAverage !== null ? girlsAverage.toFixed(2) : "NC",
  };
}

// ── Main function ─────────────────────────────────────────────────────────────

export async function fetchGlobalExamStats(
  options: FetchGlobalExamStatsOptions
): Promise<GlobalExamStatsData> {
  const { periodType, periodId, periodLabel, divisionFilter = "all", schoolYearLabel } = options;

  // 1. Récupérer toutes les classes
  const classes: ClassRecord[] = await listClasses();

  // Filtrer les classes : exclure strictement la maternelle et ne garder que les 2 cycles secondaires
  const filteredClasses = classes.filter((c) => {
    if (isMaternalClass(c)) return false;
    const cyc = getPedagogicalCycle(c);
    return cyc !== null;
  });

  // 2. Générer le bordereau de chaque classe en parallèle
  const reportResults = await Promise.allSettled(
    filteredClasses.map(async (cls) => {
      try {
        const rep = await generateClassReport(cls.id, periodType, periodId);
        return { cls, rep };
      } catch (err) {
        console.warn(`Erreur calcul bordereau classe ${cls.name}:`, err);
        return { cls, rep: null };
      }
    })
  );

  const successfulReports: Array<{ cls: ClassRecord; rep: ClassReportData }> = [];
  reportResults.forEach((res) => {
    if (res.status === "fulfilled" && res.value.rep) {
      successfulReports.push({ cls: res.value.cls, rep: res.value.rep });
    }
  });

  // 3. Extraire tous les élèves et construire les totaux
  let totalStudents = 0;
  let totalBoys = 0;
  let totalGirls = 0;
  let totalRanked = 0;

  // Accumulateurs par division
  let collegeTotalStudents = 0, collegeTotalBoys = 0, collegeTotalGirls = 0, collegeTotalRanked = 0;
  let primaireTotalStudents = 0, primaireTotalBoys = 0, primaireTotalGirls = 0, primaireTotalRanked = 0;

  // Accumulateurs par cycle
  const cycleAccumulators: Record<string, {
    students: number; boys: number; girls: number; ranked: number;
  }> = {};

  const rawRankedStudents: Array<{
    student: StudentReportRow["student"];
    classId: string;
    className: string;
    isPrimary: boolean;
    cycle: string | null;
    average: number;
    averageDisplay: string;
    classRank: number | null;
  }> = [];

  const classesBreakdown: ClassBreakdownStats[] = [];

  // Distribution globale
  const globalDist: ReportDistributionCategory[] = [
    { label: "Non Acquis", range: "< 10", count: 0, color: "#EF4444" },
    { label: "Passable", range: "10 - 11.99", count: 0, color: "#F59E0B" },
    { label: "Assez Bien", range: "12 - 13.99", count: 0, color: "#3B82F6" },
    { label: "Bien", range: "14 - 15.99", count: 0, color: "#10B981" },
    { label: "Très Bien", range: "16 - 20", count: 0, color: "#8B5CF6" },
  ];

  successfulReports.forEach(({ cls, rep }) => {
    const cycle = getPedagogicalCycle(cls);
    if (!cycle) return;
    const isPrimary = false;

    totalStudents += rep.stats.totalStudents;
    totalBoys += rep.stats.totalBoys ?? 0;
    totalGirls += rep.stats.totalGirls ?? 0;
    totalRanked += rep.stats.rankedStudentsCount;

    // Accumulation division
    if (isPrimary) {
      primaireTotalStudents += rep.stats.totalStudents;
      primaireTotalBoys += rep.stats.totalBoys ?? 0;
      primaireTotalGirls += rep.stats.totalGirls ?? 0;
      primaireTotalRanked += rep.stats.rankedStudentsCount;
    } else {
      collegeTotalStudents += rep.stats.totalStudents;
      collegeTotalBoys += rep.stats.totalBoys ?? 0;
      collegeTotalGirls += rep.stats.totalGirls ?? 0;
      collegeTotalRanked += rep.stats.rankedStudentsCount;
    }

    // Accumulation cycle
    if (!cycleAccumulators[cycle]) {
      cycleAccumulators[cycle] = { students: 0, boys: 0, girls: 0, ranked: 0 };
    }
    cycleAccumulators[cycle].students += rep.stats.totalStudents;
    cycleAccumulators[cycle].boys += rep.stats.totalBoys ?? 0;
    cycleAccumulators[cycle].girls += rep.stats.totalGirls ?? 0;
    cycleAccumulators[cycle].ranked += rep.stats.rankedStudentsCount;

    // Agréger distribution
    rep.distribution.forEach((d, idx) => {
      if (globalDist[idx]) {
        globalDist[idx].count += d.count;
      }
    });

    // Extraire meilleur et dernier élève de la classe
    const rankedRows = rep.rows.filter((r) => r.isRanked && r.average !== null);
    rankedRows.sort((a, b) => (b.average ?? 0) - (a.average ?? 0));

    const topRow = rankedRows[0] || null;
    const lowestRow = rankedRows.length > 0 ? rankedRows[rankedRows.length - 1] : null;

    const classFailRate = rep.stats.successRate !== null ? Math.round((100 - rep.stats.successRate) * 100) / 100 : null;

    classesBreakdown.push({
      classId: cls.id,
      className: cls.name,
      level: cls.level,
      cycle,
      divisionName: (cls as any).divisions?.nom,
      totalStudents: rep.stats.totalStudents,
      totalBoys: rep.stats.totalBoys ?? 0,
      totalGirls: rep.stats.totalGirls ?? 0,
      rankedCount: rep.stats.rankedStudentsCount,
      classAverage: rep.stats.classAverage,
      classAverageDisplay: rep.stats.classAverageDisplay,
      successRate: rep.stats.successRate,
      failureRate: classFailRate,
      topStudent: topRow
        ? {
            name: `${topRow.student.last_name} ${topRow.student.first_name}`,
            gender: topRow.student.gender || "M",
            average: topRow.average,
            display: topRow.averageDisplay,
          }
        : null,
      lowestStudent: lowestRow
        ? {
            name: `${lowestRow.student.last_name} ${lowestRow.student.first_name}`,
            gender: lowestRow.student.gender || "M",
            average: lowestRow.average,
            display: lowestRow.averageDisplay,
          }
        : null,
    });

    // Récupérer tous les élèves classés pour le classement général
    rankedRows.forEach((r) => {
      if (r.average !== null) {
        rawRankedStudents.push({
          student: r.student,
          classId: cls.id,
          className: cls.name,
          isPrimary,
          cycle,
          average: r.average,
          averageDisplay: r.averageDisplay,
          classRank: r.rank,
        });
      }
    });
  });

  // Trier les classes par nom
  classesBreakdown.sort((a, b) => a.className.localeCompare(b.className));

  // 4. Classement général de l'établissement (tri décroissant par moyenne)
  rawRankedStudents.sort((a, b) => b.average - a.average);

  let currentSchoolRank = 1;
  const allRankedStudents: RankedSchoolStudent[] = rawRankedStudents.map((item, idx) => {
    if (idx > 0 && item.average < rawRankedStudents[idx - 1].average) {
      currentSchoolRank = idx + 1;
    }
    return {
      schoolRank: currentSchoolRank,
      classRank: item.classRank,
      studentId: item.student.id,
      matricule: item.student.matricule || "",
      firstName: item.student.first_name,
      lastName: item.student.last_name,
      fullName: `${item.student.last_name.toUpperCase()} ${item.student.first_name || ""}`.trim(),
      gender: item.student.gender || "M",
      classId: item.classId,
      className: item.className,
      average: item.average,
      averageDisplay: item.averageDisplay,
      isRanked: true,
    };
  });

  // Top 5 et Flop 5
  const top5 = allRankedStudents.slice(0, 5);
  const bottom5 = allRankedStudents.length > 5 ? allRankedStudents.slice(-5) : allRankedStudents.slice();

  // 5. Calculs des moyennes et taux par sexe et global
  const allAverages = allRankedStudents.map((s) => s.average as number);
  const overallAverage =
    allAverages.length > 0 ? allAverages.reduce((a, b) => a + b, 0) / allAverages.length : null;

  const boysStudents = allRankedStudents.filter((s) => s.gender === "M");
  const girlsStudents = allRankedStudents.filter((s) => s.gender === "F");

  const boysAverage =
    boysStudents.length > 0
      ? boysStudents.reduce((a, b) => a + (b.average || 0), 0) / boysStudents.length
      : null;

  const girlsAverage =
    girlsStudents.length > 0
      ? girlsStudents.reduce((a, b) => a + (b.average || 0), 0) / girlsStudents.length
      : null;

  const successCount = allAverages.filter((v) => v >= 10).length;
  const successRate = allAverages.length > 0 ? Math.round((successCount / allAverages.length) * 10000) / 100 : null;

  const boysSuccessCount = boysStudents.filter((s) => (s.average || 0) >= 10).length;
  const boysSuccessRate =
    boysStudents.length > 0 ? Math.round((boysSuccessCount / boysStudents.length) * 10000) / 100 : null;

  const girlsSuccessCount = girlsStudents.filter((s) => (s.average || 0) >= 10).length;
  const girlsSuccessRate =
    girlsStudents.length > 0 ? Math.round((girlsSuccessCount / girlsStudents.length) * 10000) / 100 : null;

  const maxAverage = allAverages.length > 0 ? Math.max(...allAverages) : null;
  const minAverage = allAverages.length > 0 ? Math.min(...allAverages) : null;

  const boysPercent = totalStudents > 0 ? Math.round((totalBoys / totalStudents) * 1000) / 10 : 0;
  const girlsPercent = totalStudents > 0 ? Math.round((totalGirls / totalStudents) * 1000) / 10 : 0;

  // 6. Division breakdown (Collège vs Primaire)
  // Simplification: use direct filter on rawRankedStudents isPrimary
  const collegeRanked = rawRankedStudents.filter((r) => !r.isPrimary).map((r) => ({
    ...r, schoolRank: 0, classRank: r.classRank, studentId: r.student.id,
    matricule: r.student.matricule || "", firstName: r.student.first_name,
    lastName: r.student.last_name, fullName: `${r.student.last_name} ${r.student.first_name}`.trim(),
    gender: (r.student.gender || "M") as "M" | "F", averageDisplay: r.averageDisplay, isRanked: true,
  }));
  const primaireRanked = rawRankedStudents.filter((r) => r.isPrimary).map((r) => ({
    ...r, schoolRank: 0, classRank: r.classRank, studentId: r.student.id,
    matricule: r.student.matricule || "", firstName: r.student.first_name,
    lastName: r.student.last_name, fullName: `${r.student.last_name} ${r.student.first_name}`.trim(),
    gender: (r.student.gender || "M") as "M" | "F", averageDisplay: r.averageDisplay, isRanked: true,
  }));

  const divisionBreakdown = {
    college: computeDivisionStats("Collège", collegeRanked, collegeTotalStudents, collegeTotalBoys, collegeTotalGirls, collegeTotalRanked),
    primaire: computeDivisionStats("Primaire", primaireRanked, primaireTotalStudents, primaireTotalBoys, primaireTotalGirls, primaireTotalRanked),
  };

  // 7. Cycle breakdown (Premier Cycle 6ème à 3ème, Deuxième Cycle 2nde à 1ère)
  const cycleOrder = [
    "Premier Cycle (6ème à 3ème)",
    "Deuxième Cycle (2nde à 1ère)",
  ];
  const cycleBreakdown: DivisionStats[] = cycleOrder
    .filter((cycle) => cycleAccumulators[cycle])
    .map((cycle) => {
      const acc = cycleAccumulators[cycle];
      const cycleRanked = rawRankedStudents.filter((r) => r.cycle === cycle).map((r) => ({
        ...r, schoolRank: 0, classRank: r.classRank, studentId: r.student.id,
        matricule: r.student.matricule || "", firstName: r.student.first_name,
        lastName: r.student.last_name, fullName: `${r.student.last_name} ${r.student.first_name}`.trim(),
        gender: (r.student.gender || "M") as "M" | "F", averageDisplay: r.averageDisplay, isRanked: true,
      }));
      const cycleStats = computeDivisionStats(cycle, cycleRanked, acc.students, acc.boys, acc.girls, acc.ranked);
      cycleStats.classes = classesBreakdown.filter((c) => c.cycle === cycle);
      return cycleStats;
    });

  return {
    periodType,
    periodId,
    periodLabel,
    schoolYearLabel,
    divisionFilter,
    stats: {
      totalStudents,
      totalBoys,
      totalGirls,
      boysPercent,
      girlsPercent,
      totalRanked,
      totalUnranked: Math.max(0, totalStudents - totalRanked),
      overallAverage,
      overallAverageDisplay: overallAverage !== null ? overallAverage.toFixed(2) : "NC",
      boysAverage,
      boysAverageDisplay: boysAverage !== null ? boysAverage.toFixed(2) : "NC",
      girlsAverage,
      girlsAverageDisplay: girlsAverage !== null ? girlsAverage.toFixed(2) : "NC",
      successCount,
      successRate,
      boysSuccessRate,
      girlsSuccessRate,
      maxAverage,
      maxAverageDisplay: maxAverage !== null ? maxAverage.toFixed(2) : "NC",
      minAverage,
      minAverageDisplay: minAverage !== null ? minAverage.toFixed(2) : "NC",
    },
    divisionBreakdown,
    cycleBreakdown,
    top5,
    bottom5,
    allRankedStudents,
    classesBreakdown,
    distribution: globalDist,
  };
}
