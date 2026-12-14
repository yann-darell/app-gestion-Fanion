/**
 * Fonctions de calcul centralisées pour les notes, moyennes et lettres/appréciations.
 * Plateforme Le Fanion.
 */

/**
 * Calcule la lettre de matière à partir d'un score (0 à 20).
 * Barème confirmé :
 * < 10 -> D | 10–11.99 -> C | 12–13.99 -> C+ | 14–14.99 -> B | 15–15.99 -> B+ | 16–17.99 -> A | 18–20 -> A+
 */
export function getSubjectLetterGrade(score: number): string {
  if (score < 10) return "D";
  if (score < 12) return "C";
  if (score < 14) return "C+";
  if (score < 15) return "B";
  if (score < 16) return "B+";
  if (score < 18) return "A";
  return "A+";
}

/**
 * Calcule l'appréciation officielle d'une matière à partir d'une note sur 20.
 * Barème :
 * - 0 à 10         -> Non acquis
 * - 10,01 à 14,99  -> En cours d'acquisition
 * - 15 à 18        -> Acquis
 * - 18,01 à 20     -> Expert
 */
export function getSubjectAppreciation(score: number | null | undefined): string {
  if (score === null || score === undefined || isNaN(score)) return "NC";
  const rounded = Math.round(score * 100) / 100;
  if (rounded <= 10) return "Non acquis";
  if (rounded < 15) return "En cours d'acquisition";
  if (rounded <= 18) return "Acquis";
  return "Expert";
}

/**
 * Supprime les doublons de sous-évaluations « Pratique » (en particulier la 2ème
 * occurrence sur une même compétence/domaine qui fausse les totaux et moyennes).
 * Conserve toujours la 1ère occurrence selon `order_index`.
 */
export function deduplicatePrimarySubEvaluations<
  T extends { id: string; domain_id: string; label: string; order_index: number }
>(subEvaluations: T[]): T[] {
  const sorted = [...subEvaluations].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const seenPratiqueByDomain = new Set<string>();
  const seenLabelByDomain = new Set<string>();

  return sorted.filter((sub) => {
    const normalizedLabel = (sub.label || "")
      .replace(/^\d+\s*:\s*/, "")
      .trim()
      .toLowerCase();
    const labelKey = `${sub.domain_id}::${normalizedLabel}`;

    if (normalizedLabel.includes("pratique")) {
      if (seenPratiqueByDomain.has(sub.domain_id)) {
        return false;
      }
      seenPratiqueByDomain.add(sub.domain_id);
    }

    if (normalizedLabel && seenLabelByDomain.has(labelKey)) {
      return false;
    }
    if (normalizedLabel) {
      seenLabelByDomain.add(labelKey);
    }
    return true;
  });
}

export interface PrimarySubGradeItem {
  sub_evaluation_id: string;
  primary_evaluation_id: string;
  score: number;
}

/**
 * Calcule le score d'un élève sur un domaine APC primaire pour un mois ou un trimestre.
 * En mode trimestre (plusieurs évaluations mensuelles), calcule pour chaque critère la moyenne
 * sur les mois évalués (somme / nb_mois_évalués) puis additionne ces moyennes par critère.
 */
export function calculatePrimaryDomainScore(
  domainSubIds: string[],
  studentGrades: PrimarySubGradeItem[]
): number | null {
  if (!domainSubIds || domainSubIds.length === 0 || !studentGrades || studentGrades.length === 0) {
    return null;
  }

  let domainTotal = 0;
  let hasAny = false;

  for (const subId of domainSubIds) {
    const subGrades = studentGrades.filter((g) => g.sub_evaluation_id === subId);
    if (subGrades.length === 0) continue;

    const byEval = new Map<string, number>();
    for (const g of subGrades) {
      byEval.set(g.primary_evaluation_id, g.score);
    }

    const values = Array.from(byEval.values());
    if (values.length > 0) {
      const avg = values.reduce((acc, v) => acc + v, 0) / values.length;
      domainTotal += avg;
      hasAny = true;
    }
  }

  return hasAny ? domainTotal : null;
}

/**
 * Calcule le code d'appréciation global à partir de la moyenne trimestrielle générale (0 à 20).
 * Formule officielle Le Fanion :
 * < 10 -> CNA | 10–11.99 -> CMA | 12–13.99 -> CA | 14–15.99 -> CBA | 16–20 -> CTBA
 */
export function getAppreciationCode(termAverage: number): string {
  if (termAverage < 10) return "CNA";
  if (termAverage < 12) return "CMA";
  if (termAverage < 14) return "CA";
  if (termAverage < 16) return "CBA";
  return "CTBA";
}

/**
 * Formate un rang sous forme ordinale française (1er, 2ème, 3ème, etc., avec gestion des ex-æquo).
 */
export function formatOrdinalRank(rank: number | null | undefined, isTie: boolean = false): string {
  if (rank === null || rank === undefined || rank <= 0) return "-";
  const suffix = rank === 1 ? "er" : "ème";
  return `${rank}${suffix}${isTie ? " ex" : ""}`;
}

/**
 * Libellé complet du code d'appréciation
 */
export function getAppreciationLabel(code: string): string {
  switch (code) {
    case "CNA":
      return "Compétence Non Acquise";
    case "CMA":
      return "Compétence Minimale Acquise";
    case "CA":
      return "Compétence Acquise";
    case "CBA":
      return "Compétence Bien Acquise";
    case "CTBA":
      return "Compétence Très Bien Acquise";
    default:
      return code;
  }
}

export interface SubjectScoreItem {
  score: number;
  coefficient: number;
}

/**
 * Calcule la moyenne d'une séquence pour un ensemble de notes et coefficients.
 * Moyenne = Σ(note × coef) / Σ(coef)
 */
export function calculateSequenceAverage(items: SubjectScoreItem[]): number | null {
  if (!items || items.length === 0) return null;

  let totalPoints = 0;
  let totalCoefs = 0;

  for (const item of items) {
    if (typeof item.score === "number" && typeof item.coefficient === "number" && item.coefficient > 0) {
      totalPoints += item.score * item.coefficient;
      totalCoefs += item.coefficient;
    }
  }

  if (totalCoefs === 0) return null;
  return Math.round((totalPoints / totalCoefs) * 100) / 100;
}

export interface SubjectTermItem {
  seq1Score?: number | null;
  seq2Score?: number | null;
  coefficient: number;
}

/**
 * Calcule la moyenne trimestrielle d'un élève.
 * Pour chaque matière : score_trimestre = (score_seq1 + score_seq2) / 2
 * Moyenne trimestrielle générale = Σ(score_trimestre × coef) / Σ(coef)
 */
export function calculateTermAverage(subjects: SubjectTermItem[]): number | null {
  if (!subjects || subjects.length === 0) return null;

  let totalPoints = 0;
  let totalCoefs = 0;

  for (const item of subjects) {
    const s1 = typeof item.seq1Score === "number" ? item.seq1Score : null;
    const s2 = typeof item.seq2Score === "number" ? item.seq2Score : null;

    let subjectAverage: number | null = null;
    if (s1 !== null && s2 !== null) {
      subjectAverage = (s1 + s2) / 2;
    } else if (s1 !== null) {
      subjectAverage = s1;
    } else if (s2 !== null) {
      subjectAverage = s2;
    }

    if (subjectAverage !== null && typeof item.coefficient === "number" && item.coefficient > 0) {
      totalPoints += subjectAverage * item.coefficient;
      totalCoefs += item.coefficient;
    }
  }

  if (totalCoefs === 0) return null;
  return Math.round((totalPoints / totalCoefs) * 100) / 100;
}
