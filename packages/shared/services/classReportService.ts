import { listGrades, deduplicatePrimarySubEvaluations } from "../api/grades";
import { listStudents, StudentRecord } from "../api/students";
import {
  listSubjects,
  listCoefficients,
  listSequences,
  SubjectRecord,
} from "../api/subjects";

import { supabase } from "../api/supabaseClient";
import { formatOrdinalRank, calculatePrimaryDomainScore } from "../api/gradeCalculations";

export interface StudentSubjectGrade {
  subject_id: string;
  score: number | null; // null si non noté ou NC
  displayValue: string; // "NC" ou string décimale (ex: "14.50")
  isNC: boolean;
  subjectRank?: number | null; // Rang de l'élève dans cette matière
  subjectRankDisplay?: string; // "1er", "2ème ex", etc.
  term1Score?: number | null;
  term2Score?: number | null;
  term3Score?: number | null;
}

export interface StudentReportRow {
  student: StudentRecord;
  gradesBySubject: Record<string, StudentSubjectGrade>;
  average: number | null; // null si non calculable / NC
  averageDisplay: string; // "NC" ou "13.22"
  rank: number | null;
  rankDisplay: string; // "1er/8", "2ex/8", ou "NC" / "-"
  ordinalRankDisplay?: string; // "1er", "2ème", "2ème ex" (sans le /total)
  isRanked: boolean;
  termAverages?: {
    term1: number | null;
    term2: number | null;
    term3: number | null;
  };
}

export interface ReportDistributionCategory {
  label: string;
  range: string;
  count: number;
  color: string;
}

export interface ClassReportData {
  class_id: string;
  periodType: "sequence" | "term" | "month" | "annual";
  periodId: string;
  subjects: Array<SubjectRecord & { coefficient: number }>;
  rows: StudentReportRow[];
  stats: {
    totalStudents: number;
    totalBoys: number;
    totalGirls: number;
    rankedStudentsCount: number;
    classAverage: number | null;
    classAverageDisplay: string;
    maxAverage: number | null;
    maxAverageDisplay: string;
    minAverage: number | null;
    minAverageDisplay: string;
    successRate: number | null; // % >= 10
  };
  distribution: ReportDistributionCategory[];
  /** Moyenne de la classe pour chaque matière (calculée sur les élèves ayant une note valide) */
  subjectAverages: Record<string, { average: number | null; display: string }>;
}

/**
 * RÈGLE MÉTIER NC (Notes non communiquées / non calculées) :
 * - Mode Séquence : Si la note d'une matière n'est pas saisie, elle est marquée NC (score: null).
 * - Mode Trimestre : Une note trimestrielle exige que les 2 séquences du trimestre soient saisies.
 *   Si une seule séquence est notée (ou aucune), la note trimestrielle est "NC" (score: null).
 *   Une note manquante n'est JAMAIS convertie en 0 par défaut.
 * - Moyenne générale : Calculée sur la somme des coefficients des matières dont la note est valide.
 *   Si aucune matière n'est notée ou si les données sont insuffisantes pour déterminer une moyenne significative,
 *   la moyenne générale est null ("NC") et l'élève est exclu du classement.
 */
export async function generateClassReport(
  classId: string,
  periodType: "sequence" | "term" | "month" | "annual",
  periodId: string
): Promise<ClassReportData> {
  // Détection si classe primaire
  const { data: clsData } = await supabase
    .from("classes")
    .select("id, name, level, division_id, school_year_id, divisions(nom)")
    .eq("id", classId)
    .maybeSingle();

  const divisionName = ((clsData as any)?.divisions?.nom || "").toLowerCase();
  const isPrimary = periodType === "month" || divisionName.includes("primaire") || divisionName.includes("primary");

  if (isPrimary) {
    return generatePrimaryClassReportInternal(classId, clsData, periodType as "sequence" | "term" | "month", periodId);
  }

  if (periodType === "annual") {
    return generateAnnualClassReportInternal(classId, clsData, periodId);
  }

  // 1. Récupérer la liste des élèves de la classe
  const students = await listStudents({ classId });

  // 2. Récupérer les coefficients des matières configurées pour cette classe
  const classCoeffs = await listCoefficients(classId);
  const allSubjects = await listSubjects();
  
  // Mapper les matières configurées avec leur coefficient
  const activeSubjects = classCoeffs
    .map((c) => {
      const sub = allSubjects.find((s) => s.id === c.subject_id);
      if (!sub) return null;
      return {
        ...sub,
        coefficient: c.coefficient,
      };
    })
    .filter((s): s is SubjectRecord & { coefficient: number } => s !== null);

  // 3. Récupérer les notes selon la période choisie (Séquence ou Trimestre)
  let targetSequenceIds: string[] = [];

  if (periodType === "sequence") {
    targetSequenceIds = [periodId];
  } else {
    // Si c'est un trimestre, trouver les 2 séquences de ce trimestre
    const allSequences = await listSequences();
    const termSequences = allSequences.filter((seq) => seq.term_id === periodId);
    targetSequenceIds = termSequences.map((seq) => seq.id);
  }

  // Récupérer l'ensemble des notes de la classe pour ces séquences
  const rawGrades = await listGrades({ class_id: classId });
  const filteredGrades = rawGrades.filter((g) => targetSequenceIds.includes(g.sequence_id));

  // 4. Calculer la matrice des notes et moyennes par élève
  const rows: StudentReportRow[] = students.map((student) => {
    const gradesBySubject: Record<string, StudentSubjectGrade> = {};
    let weightedSum = 0;
    let totalCoeff = 0;

    activeSubjects.forEach((sub) => {
      const studentSubGrades = filteredGrades.filter(
        (g) => g.student_id === student.id && g.subject_id === sub.id
      );

      let finalScore: number | null = null;
      let isNC = true;

      if (periodType === "sequence") {
        const seqGrade = studentSubGrades.find((g) => g.sequence_id === periodId);
        if (seqGrade && typeof seqGrade.score === "number") {
          finalScore = seqGrade.score;
          isNC = false;
        }
      } else {
        // Mode Trimestre : Exige la présence des 2 séquences (si 2 séquences existent dans le trimestre)
        if (targetSequenceIds.length >= 2) {
          const seq1Grade = studentSubGrades.find((g) => g.sequence_id === targetSequenceIds[0]);
          const seq2Grade = studentSubGrades.find((g) => g.sequence_id === targetSequenceIds[1]);

          if (
            seq1Grade &&
            typeof seq1Grade.score === "number" &&
            seq2Grade &&
            typeof seq2Grade.score === "number"
          ) {
            finalScore = (seq1Grade.score + seq2Grade.score) / 2;
            isNC = false;
          } else {
            // Si une des 2 séquences manque -> NC !
            finalScore = null;
            isNC = true;
          }
        } else if (targetSequenceIds.length === 1) {
          const singleGrade = studentSubGrades.find((g) => g.sequence_id === targetSequenceIds[0]);
          if (singleGrade && typeof singleGrade.score === "number") {
            finalScore = singleGrade.score;
            isNC = false;
          }
        }
      }

      gradesBySubject[sub.id] = {
        subject_id: sub.id,
        score: finalScore,
        displayValue: isNC || finalScore === null ? "NC" : finalScore.toFixed(2),
        isNC,
      };

      if (!isNC && finalScore !== null) {
        weightedSum += finalScore * sub.coefficient;
        totalCoeff += sub.coefficient;
      }
    });

    const average = totalCoeff > 0 ? weightedSum / totalCoeff : null;

    return {
      student,
      gradesBySubject,
      average,
      averageDisplay: average !== null ? average.toFixed(2) : "NC",
      rank: null,
      rankDisplay: "NC",
      ordinalRankDisplay: "NC",
      isRanked: false,
    };
  });

  // 4b. Calcul des rangs par matière (Rang par matière sur les élèves ayant composé)
  activeSubjects.forEach((sub) => {
    // Récupérer les notes valides pour cette matière
    const subGrades = rows
      .map((r) => ({
        studentId: r.student.id,
        grade: r.gradesBySubject[sub.id],
      }))
      .filter((item) => item.grade && !item.grade.isNC && item.grade.score !== null);

    // Trier les notes par ordre décroissant
    subGrades.sort((a, b) => (b.grade.score as number) - (a.grade.score as number));

    let currRank = 1;
    for (let i = 0; i < subGrades.length; i++) {
      const isTieWithPrev = i > 0 && subGrades[i].grade.score === subGrades[i - 1].grade.score;
      if (isTieWithPrev) {
        subGrades[i].grade.subjectRank = subGrades[i - 1].grade.subjectRank;
      } else {
        currRank = i + 1;
        subGrades[i].grade.subjectRank = currRank;
      }
    }

    // Formater l'affichage ordinal du rang de la matière (1er, 2ème, 2ème ex, etc.)
    for (let i = 0; i < subGrades.length; i++) {
      const isTieWithNext = i < subGrades.length - 1 && subGrades[i + 1].grade.score === subGrades[i].grade.score;
      const isTieWithPrev = i > 0 && subGrades[i - 1].grade.score === subGrades[i].grade.score;
      const isTie = isTieWithNext || isTieWithPrev;
      const r = subGrades[i].grade.subjectRank;
      subGrades[i].grade.subjectRankDisplay = formatOrdinalRank(r, isTie);
    }
  });

  // 5. Appliquer le Classement Général (sur les élèves ayant une moyenne calculable)
  const rankedRows = rows.filter((r) => r.average !== null);
  rankedRows.sort((a, b) => (b.average as number) - (a.average as number));

  const totalRanked = rankedRows.length;

  let currentRank = 1;
  for (let i = 0; i < rankedRows.length; i++) {
    if (i > 0 && rankedRows[i].average === rankedRows[i - 1].average) {
      rankedRows[i].rank = rankedRows[i - 1].rank;
    } else {
      currentRank = i + 1;
      rankedRows[i].rank = currentRank;
    }
    rankedRows[i].isRanked = true;
  }

  // Ajuster le formatage du rang : avec dénominateur pour les bordereaux et sans dénominateur (ordinalRankDisplay)
  for (let i = 0; i < rankedRows.length; i++) {
    const hasNextTie = i < rankedRows.length - 1 && rankedRows[i + 1].average === rankedRows[i].average;
    const hasPrevTie = i > 0 && rankedRows[i - 1].average === rankedRows[i].average;
    const isTie = hasNextTie || hasPrevTie;

    rankedRows[i].rankDisplay = `${rankedRows[i].rank}${isTie ? "ex" : ""}/${totalRanked}`;
    rankedRows[i].ordinalRankDisplay = formatOrdinalRank(rankedRows[i].rank, isTie);
  }

  // Remettre à jour les lignes initiales avec les informations de classement
  const rowMap = new Map(rankedRows.map((r) => [r.student.id, r]));
  const finalRows = rows.map((r) => rowMap.get(r.student.id) || r);

  // 6. Calcul des Statistiques Générales
  const validAverages = finalRows
    .map((r) => r.average)
    .filter((avg): avg is number => avg !== null);

  const classAvgSum = validAverages.reduce((acc, v) => acc + v, 0);
  const classAverage = validAverages.length > 0 ? classAvgSum / validAverages.length : null;
  const maxAverage = validAverages.length > 0 ? Math.max(...validAverages) : null;
  const minAverage = validAverages.length > 0 ? Math.min(...validAverages) : null;
  
  const successCount = validAverages.filter((v) => v >= 10).length;
  const successRate = validAverages.length > 0 ? (successCount / validAverages.length) * 100 : null;

  // 7. Graphique de Distribution des Moyennes (Tranches officielles)
  const distribution: ReportDistributionCategory[] = [
    { label: "Non Acquis", range: "< 10", count: 0, color: "#EF4444" },
    { label: "Passable (CMA)", range: "10 - 11.99", count: 0, color: "#F59E0B" },
    { label: "Assez Bien (CA)", range: "12 - 13.99", count: 0, color: "#3B82F6" },
    { label: "Bien (CBA)", range: "14 - 15.99", count: 0, color: "#10B981" },
    { label: "Très Bien (CTBA)", range: "16 - 20", count: 0, color: "#8B5CF6" },
  ];

  validAverages.forEach((avg) => {
    if (avg < 10) distribution[0].count++;
    else if (avg < 12) distribution[1].count++;
    else if (avg < 14) distribution[2].count++;
    else if (avg < 16) distribution[3].count++;
    else distribution[4].count++;
  });

  // 8. Calcul des moyennes de classe par matière
  const subjectAverages: Record<string, { average: number | null; display: string }> = {};
  activeSubjects.forEach((sub) => {
    const validScores = finalRows
      .map((r) => r.gradesBySubject[sub.id])
      .filter((g) => g && !g.isNC && g.score !== null)
      .map((g) => g.score as number);
    const avg = validScores.length > 0
      ? validScores.reduce((acc, v) => acc + v, 0) / validScores.length
      : null;
    subjectAverages[sub.id] = {
      average: avg,
      display: avg !== null ? avg.toFixed(2) : "NC",
    };
  });

  return {
    class_id: classId,
    periodType,
    periodId,
    subjects: activeSubjects,
    rows: finalRows,
    stats: {
      totalStudents: students.length,
      totalBoys: students.filter((s) => s.gender === "M").length,
      totalGirls: students.filter((s) => s.gender === "F").length,
      rankedStudentsCount: totalRanked,
      classAverage,
      classAverageDisplay: classAverage !== null ? classAverage.toFixed(2) : "NC",
      maxAverage,
      maxAverageDisplay: maxAverage !== null ? maxAverage.toFixed(2) : "NC",
      minAverage,
      minAverageDisplay: minAverage !== null ? minAverage.toFixed(2) : "NC",
      successRate,
    },
    distribution,
    subjectAverages,
  };
}

/**
 * Génère le bordereau de notes du Primaire (APC par domaines / mois)
 */
async function generatePrimaryClassReportInternal(
  classId: string,
  clsData: any,
  periodType: "sequence" | "term" | "month",
  periodId: string
): Promise<ClassReportData> {
  const students = await listStudents({ classId, status: "active" });
  const classLevel = clsData?.level || "SIL";

  // 1. Structure APC
  const [{ data: domains }, { data: subEvals }, { data: scales }] = await Promise.all([
    supabase.from("primary_domains").select("*").order("order_index", { ascending: true }),
    supabase.from("primary_sub_evaluations").select("*").order("order_index", { ascending: true }),
    supabase.from("primary_scales").select("*").or(`class_id.eq.${classId},level.eq.${classLevel}`),
  ]);

  const domainList = domains || [];
  const subEvalList = deduplicatePrimarySubEvaluations(subEvals || []);
  const scaleList = (scales || []).filter((sc: any) => !sc.class_id || sc.class_id === classId);

  // Priorité aux barèmes spécifiques à la classe sur les barèmes génériques du niveau
  const sortedScales = [...scaleList].sort((a: any, b: any) => {
    const aCls = a.class_id === classId ? 1 : 0;
    const bCls = b.class_id === classId ? 1 : 0;
    return aCls - bCls;
  });

  const scaleMap = new Map<string, number>();
  sortedScales.forEach((sc: any) => scaleMap.set(sc.sub_evaluation_id, Number(sc.max_score)));

  // Associer chaque sous-évaluation à son domaine
  const subToDomain = new Map<string, string>();
  subEvalList.forEach((sub) => subToDomain.set(sub.id, sub.domain_id));

  // Calculer le barème max de chaque domaine pour ce niveau
  const domainMaxMap = new Map<string, number>();
  subEvalList.forEach((sub) => {
    const dId = sub.domain_id;
    const max = scaleMap.get(sub.id) || 10;
    domainMaxMap.set(dId, (domainMaxMap.get(dId) || 0) + max);
  });

  const activeSubjects: Array<SubjectRecord & { coefficient: number }> = domainList.map((d) => ({
    id: d.id,
    name: d.name,
    code: String(d.code || "").trim().toUpperCase() === "6A2" ? "3A" : d.code,
    division_id: clsData?.division_id || "primaire",
    coefficient: domainMaxMap.get(d.id) || 20,
    created_at: new Date().toISOString(),
  }));

  // 2. Évaluations primaires pour la période
  let evalIds: string[] = [];
  if (periodType === "month") {
    const { data: evals } = await supabase
      .from("primary_evaluations")
      .select("id")
      .eq("primary_month_id", periodId);
    evalIds = (evals || []).map((e) => e.id);
  } else {
    // Mode Trimestre : mois rattachés au trimestre
    const { data: months } = await supabase
      .from("primary_months")
      .select("id")
      .eq("term_id", periodId);
    const mIds = (months || []).map((m) => m.id);
    if (mIds.length > 0) {
      const { data: evals } = await supabase
        .from("primary_evaluations")
        .select("id")
        .in("primary_month_id", mIds);
      evalIds = (evals || []).map((e) => e.id);
    }
  }

  // 3. Notes primaires (avec primary_evaluation_id pour calculer la moyenne par mois en mode trimestre)
  let grades: Array<{
    student_id: string;
    sub_evaluation_id: string;
    primary_evaluation_id: string;
    score: number;
  }> = [];
  if (evalIds.length > 0 && students.length > 0) {
    const { data: rawGrades } = await supabase
      .from("primary_grades")
      .select("student_id, sub_evaluation_id, primary_evaluation_id, score")
      .in("primary_evaluation_id", evalIds)
      .in("student_id", students.map((s) => s.id));
    grades = (rawGrades || []).map((g) => ({
      student_id: g.student_id,
      sub_evaluation_id: g.sub_evaluation_id,
      primary_evaluation_id: g.primary_evaluation_id,
      score: Number(g.score),
    }));
  }

  // Barème total maximum de tous les domaines réunis pour cette classe
  const totalClassMaxScore = Array.from(domainMaxMap.values()).reduce((sum, v) => sum + v, 0) || 100;

  // 4. Calcul de la matrice des notes par élève et domaine
  const rows: StudentReportRow[] = students.map((student) => {
    const gradesBySubject: Record<string, StudentSubjectGrade> = {};
    const studentGrades = grades.filter((g) => g.student_id === student.id);
    let studentTotalPoints = 0;
    let hasAnyGrade = false;

    activeSubjects.forEach((dom) => {
      const domMax = domainMaxMap.get(dom.id) || 20;

      // Sous-évaluations de ce domaine
      const domSubIds = subEvalList.filter((s) => s.domain_id === dom.id).map((s) => s.id);
      const domScore = calculatePrimaryDomainScore(domSubIds, studentGrades);

      if (domScore !== null) {
        hasAnyGrade = true;
        studentTotalPoints += domScore;
        gradesBySubject[dom.id] = {
          subject_id: dom.id,
          score: domScore,
          displayValue: `${domScore.toFixed(2)} / ${domMax}`,
          isNC: false,
        };
      } else {
        gradesBySubject[dom.id] = {
          subject_id: dom.id,
          score: null,
          displayValue: "NC",
          isNC: true,
        };
      }
    });

    // Moyenne ramenée sur 20 pour conformité avec le système de classement et Recharts
    const average = hasAnyGrade && totalClassMaxScore > 0
      ? (studentTotalPoints / totalClassMaxScore) * 20
      : null;

    return {
      student,
      gradesBySubject,
      average,
      averageDisplay: average !== null ? average.toFixed(2) : "NC",
      rank: null,
      rankDisplay: "NC",
      isRanked: false,
    };
  });

  // 5. Classement
  const rankedRows = rows.filter((r) => r.average !== null);
  rankedRows.sort((a, b) => (b.average as number) - (a.average as number));
  const totalRanked = rankedRows.length;

  let currentRank = 1;
  for (let i = 0; i < rankedRows.length; i++) {
    if (i > 0 && rankedRows[i].average === rankedRows[i - 1].average) {
      rankedRows[i].rank = rankedRows[i - 1].rank;
      rankedRows[i].rankDisplay = `${rankedRows[i].rank}ex/${totalRanked}`;
    } else {
      currentRank = i + 1;
      rankedRows[i].rank = currentRank;
      const isTie = i < rankedRows.length - 1 && rankedRows[i + 1].average === rankedRows[i].average;
      rankedRows[i].rankDisplay = `${currentRank}${isTie ? "ex" : ""}/${totalRanked}`;
    }
    rankedRows[i].isRanked = true;
  }

  // Harmonisation ex-aequo
  for (let i = 0; i < rankedRows.length; i++) {
    const hasNextTie = i < rankedRows.length - 1 && rankedRows[i + 1].average === rankedRows[i].average;
    const hasPrevTie = i > 0 && rankedRows[i - 1].average === rankedRows[i].average;
    if (hasNextTie || hasPrevTie) {
      rankedRows[i].rankDisplay = `${rankedRows[i].rank}ex/${totalRanked}`;
    } else {
      rankedRows[i].rankDisplay = `${rankedRows[i].rank}/${totalRanked}`;
    }
  }

  const rowMap = new Map(rankedRows.map((r) => [r.student.id, r]));
  const finalRows = rows.map((r) => rowMap.get(r.student.id) || r);

  // 6. Statistiques générales
  const validAverages = finalRows
    .map((r) => r.average)
    .filter((avg): avg is number => avg !== null);

  const classAvgSum = validAverages.reduce((acc, v) => acc + v, 0);
  const classAverage = validAverages.length > 0 ? classAvgSum / validAverages.length : null;
  const maxAverage = validAverages.length > 0 ? Math.max(...validAverages) : null;
  const minAverage = validAverages.length > 0 ? Math.min(...validAverages) : null;
  const successCount = validAverages.filter((v) => v >= 10).length;
  const successRate = validAverages.length > 0 ? (successCount / validAverages.length) * 100 : null;

  // 7. Distribution Recharts
  const distribution: ReportDistributionCategory[] = [
    { label: "Non Acquis", range: "< 10", count: 0, color: "#EF4444" },
    { label: "Passable (CMA)", range: "10 - 11.99", count: 0, color: "#F59E0B" },
    { label: "Assez Bien (CA)", range: "12 - 13.99", count: 0, color: "#3B82F6" },
    { label: "Bien (CBA)", range: "14 - 15.99", count: 0, color: "#10B981" },
    { label: "Très Bien (CTBA)", range: "16 - 20", count: 0, color: "#8B5CF6" },
  ];

  validAverages.forEach((avg) => {
    if (avg < 10) distribution[0].count++;
    else if (avg < 12) distribution[1].count++;
    else if (avg < 14) distribution[2].count++;
    else if (avg < 16) distribution[3].count++;
    else distribution[4].count++;
  });

  // 8. Moyennes de classe par domaine (matière)
  const subjectAverages: Record<string, { average: number | null; display: string }> = {};
  activeSubjects.forEach((sub) => {
    const validScores = finalRows
      .map((r) => r.gradesBySubject[sub.id])
      .filter((g) => g && !g.isNC && g.score !== null)
      .map((g) => g.score as number);
    const avg = validScores.length > 0
      ? validScores.reduce((acc, v) => acc + v, 0) / validScores.length
      : null;
    subjectAverages[sub.id] = {
      average: avg,
      display: avg !== null ? avg.toFixed(2) : "NC",
    };
  });

  return {
    class_id: classId,
    periodType,
    periodId,
    subjects: activeSubjects,
    rows: finalRows,
    stats: {
      totalStudents: students.length,
      totalBoys: students.filter((s) => s.gender === "M").length,
      totalGirls: students.filter((s) => s.gender === "F").length,
      rankedStudentsCount: totalRanked,
      classAverage,
      classAverageDisplay: classAverage !== null ? classAverage.toFixed(2) : "NC",
      maxAverage,
      maxAverageDisplay: maxAverage !== null ? maxAverage.toFixed(2) : "NC",
      minAverage,
      minAverageDisplay: minAverage !== null ? minAverage.toFixed(2) : "NC",
      successRate,
    },
    distribution,
    subjectAverages,
  };
}

/**
 * Génère le bordereau annuel d'une classe de collège en combinant les 3 trimestres.
 */
async function generateAnnualClassReportInternal(
  classId: string,
  clsData: any,
  periodId: string
): Promise<ClassReportData> {
  const schoolYearId = clsData?.school_year_id || (periodId !== "annual" ? periodId : null);

  // 1. Récupérer les trimestres de l'année scolaire
  let termQuery = supabase
    .from("terms")
    .select("id, label, order_index, school_year_id")
    .order("order_index", { ascending: true });

  if (schoolYearId) {
    termQuery = termQuery.eq("school_year_id", schoolYearId);
  }

  let { data: terms } = await termQuery;
  if (!terms || terms.length === 0) {
    const { data: allTerms } = await supabase
      .from("terms")
      .select("id, label, order_index, school_year_id")
      .order("order_index", { ascending: true });
    terms = allTerms || [];
  }

  const t1 = terms.find((t) => t.order_index === 1) || terms[0];
  const t2 = terms.find((t) => t.order_index === 2) || terms[1];
  const t3 = terms.find((t) => t.order_index === 3) || terms[2];

  // 2. Calculer le bordereau pour chacun des 3 trimestres
  const [rep1, rep2, rep3] = await Promise.all([
    t1 ? generateClassReport(classId, "term", t1.id) : null,
    t2 ? generateClassReport(classId, "term", t2.id) : null,
    t3 ? generateClassReport(classId, "term", t3.id) : null,
  ]);

  // 3. Récupérer les élèves et les matières actives
  const students = await listStudents({ classId });
  const classCoeffs = await listCoefficients(classId);
  const allSubjects = await listSubjects();
  const activeSubjects = classCoeffs
    .map((c) => {
      const sub = allSubjects.find((s) => s.id === c.subject_id);
      if (!sub) return null;
      return { ...sub, coefficient: c.coefficient };
    })
    .filter((s): s is SubjectRecord & { coefficient: number } => s !== null);

  // 4. Calculer la matrice annuelle par élève
  const rows: StudentReportRow[] = students.map((student) => {
    const r1 = rep1?.rows.find((r) => r.student.id === student.id);
    const r2 = rep2?.rows.find((r) => r.student.id === student.id);
    const r3 = rep3?.rows.find((r) => r.student.id === student.id);

    const gradesBySubject: Record<string, StudentSubjectGrade> = {};
    let weightedSum = 0;
    let totalCoeff = 0;

    activeSubjects.forEach((sub) => {
      const g1 = r1?.gradesBySubject[sub.id];
      const g2 = r2?.gradesBySubject[sub.id];
      const g3 = r3?.gradesBySubject[sub.id];

      const s1 = g1 && !g1.isNC && typeof g1.score === "number" ? g1.score : null;
      const s2 = g2 && !g2.isNC && typeof g2.score === "number" ? g2.score : null;
      const s3 = g3 && !g3.isNC && typeof g3.score === "number" ? g3.score : null;

      const validScores = [s1, s2, s3].filter((s): s is number => s !== null);

      let finalScore: number | null = null;
      let isNC = true;

      if (validScores.length > 0) {
        finalScore = validScores.reduce((a, b) => a + b, 0) / validScores.length;
        isNC = false;
        weightedSum += finalScore * sub.coefficient;
        totalCoeff += sub.coefficient;
      }

      gradesBySubject[sub.id] = {
        subject_id: sub.id,
        score: finalScore,
        displayValue: isNC || finalScore === null ? "NC" : finalScore.toFixed(2),
        isNC,
        term1Score: s1,
        term2Score: s2,
        term3Score: s3,
      };
    });

    const average = totalCoeff > 0 ? weightedSum / totalCoeff : null;

    return {
      student,
      gradesBySubject,
      average,
      averageDisplay: average !== null ? average.toFixed(2) : "NC",
      rank: null,
      rankDisplay: "NC",
      ordinalRankDisplay: "NC",
      isRanked: false,
      termAverages: {
        term1: r1?.average ?? null,
        term2: r2?.average ?? null,
        term3: r3?.average ?? null,
      },
    };
  });

  // 5. Calcul des rangs par matière
  activeSubjects.forEach((sub) => {
    const subGrades = rows
      .map((r) => ({
        studentId: r.student.id,
        grade: r.gradesBySubject[sub.id],
      }))
      .filter((item) => item.grade && !item.grade.isNC && item.grade.score !== null);

    subGrades.sort((a, b) => (b.grade.score as number) - (a.grade.score as number));

    let currRank = 1;
    for (let i = 0; i < subGrades.length; i++) {
      const isTieWithPrev = i > 0 && subGrades[i].grade.score === subGrades[i - 1].grade.score;
      if (isTieWithPrev) {
        subGrades[i].grade.subjectRank = subGrades[i - 1].grade.subjectRank;
      } else {
        currRank = i + 1;
        subGrades[i].grade.subjectRank = currRank;
      }
    }

    for (let i = 0; i < subGrades.length; i++) {
      const isTieWithNext = i < subGrades.length - 1 && subGrades[i + 1].grade.score === subGrades[i].grade.score;
      const isTieWithPrev = i > 0 && subGrades[i - 1].grade.score === subGrades[i].grade.score;
      const isTie = isTieWithNext || isTieWithPrev;
      const r = subGrades[i].grade.subjectRank;
      subGrades[i].grade.subjectRankDisplay = formatOrdinalRank(r, isTie);
    }
  });

  // 6. Appliquer le Classement Général
  const rankedRows = rows.filter((r) => r.average !== null);
  rankedRows.sort((a, b) => (b.average as number) - (a.average as number));

  const totalRanked = rankedRows.length;

  let currentRank = 1;
  for (let i = 0; i < rankedRows.length; i++) {
    if (i > 0 && rankedRows[i].average === rankedRows[i - 1].average) {
      rankedRows[i].rank = rankedRows[i - 1].rank;
    } else {
      currentRank = i + 1;
      rankedRows[i].rank = currentRank;
    }
    rankedRows[i].isRanked = true;
  }

  for (let i = 0; i < rankedRows.length; i++) {
    const hasNextTie = i < rankedRows.length - 1 && rankedRows[i + 1].average === rankedRows[i].average;
    const hasPrevTie = i > 0 && rankedRows[i - 1].average === rankedRows[i].average;
    const isTie = hasNextTie || hasPrevTie;

    rankedRows[i].rankDisplay = `${rankedRows[i].rank}${isTie ? "ex" : ""}/${totalRanked}`;
    rankedRows[i].ordinalRankDisplay = formatOrdinalRank(rankedRows[i].rank, isTie);
  }

  const rowMap = new Map(rankedRows.map((r) => [r.student.id, r]));
  const finalRows = rows.map((r) => rowMap.get(r.student.id) || r);

  // 7. Calcul des Statistiques Générales
  const validAverages = finalRows
    .map((r) => r.average)
    .filter((avg): avg is number => avg !== null);

  const classAvgSum = validAverages.reduce((acc, v) => acc + v, 0);
  const classAverage = validAverages.length > 0 ? classAvgSum / validAverages.length : null;
  const maxAverage = validAverages.length > 0 ? Math.max(...validAverages) : null;
  const minAverage = validAverages.length > 0 ? Math.min(...validAverages) : null;
  
  const successCount = validAverages.filter((v) => v >= 10).length;
  const successRate = validAverages.length > 0 ? (successCount / validAverages.length) * 100 : null;

  const distribution: ReportDistributionCategory[] = [
    { label: "Non Acquis", range: "< 10", count: 0, color: "#EF4444" },
    { label: "Passable (CMA)", range: "10 - 11.99", count: 0, color: "#F59E0B" },
    { label: "Assez Bien (CA)", range: "12 - 13.99", count: 0, color: "#3B82F6" },
    { label: "Bien (CBA)", range: "14 - 15.99", count: 0, color: "#10B981" },
    { label: "Très Bien (CTBA)", range: "16 - 20", count: 0, color: "#8B5CF6" },
  ];

  validAverages.forEach((avg) => {
    if (avg < 10) distribution[0].count++;
    else if (avg < 12) distribution[1].count++;
    else if (avg < 14) distribution[2].count++;
    else if (avg < 16) distribution[3].count++;
    else distribution[4].count++;
  });

  const subjectAverages: Record<string, { average: number | null; display: string }> = {};
  activeSubjects.forEach((sub) => {
    const validScores = finalRows
      .map((r) => r.gradesBySubject[sub.id])
      .filter((g) => g && !g.isNC && g.score !== null)
      .map((g) => g.score as number);
    const avg = validScores.length > 0
      ? validScores.reduce((acc, v) => acc + v, 0) / validScores.length
      : null;
    subjectAverages[sub.id] = {
      average: avg,
      display: avg !== null ? avg.toFixed(2) : "NC",
    };
  });

  return {
    class_id: classId,
    periodType: "annual",
    periodId,
    subjects: activeSubjects,
    rows: finalRows,
    stats: {
      totalStudents: students.length,
      totalBoys: students.filter((s) => s.gender === "M").length,
      totalGirls: students.filter((s) => s.gender === "F").length,
      rankedStudentsCount: totalRanked,
      classAverage,
      classAverageDisplay: classAverage !== null ? classAverage.toFixed(2) : "NC",
      maxAverage,
      maxAverageDisplay: maxAverage !== null ? maxAverage.toFixed(2) : "NC",
      minAverage,
      minAverageDisplay: minAverage !== null ? minAverage.toFixed(2) : "NC",
      successRate,
    },
    distribution,
    subjectAverages,
  };
}
