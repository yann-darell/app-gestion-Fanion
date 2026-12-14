import React, { useState, useEffect, useCallback, useMemo } from "react";
import { CheckIcon, CheckCircleIcon, AlertTriangleIcon, SaveIcon } from "../../components/ui/Icons";
import {
  listClasses,
  listSubjects,
  listCoefficients,
  listAssignments,
  listSequences,
  listStudents,
  listGrades,
  upsertGradesBatch,
  deleteGradeByCriteria,
  listSequenceCompetencies,
  upsertSequenceCompetency,
  deleteSequenceCompetency,
  ClassRecord,
  SubjectRecord,
  SequenceRecord,
  GradeRecord,
  AssignmentRecord,
  UpsertGradeInput,
  useSelectionPersistence,
  listPrimaryMonths,
  listPrimaryApcStructure,
  listPrimaryGrades,
  upsertPrimaryGrade,
  deletePrimaryGradeByCriteria,
  getOrCreatePrimaryEvaluationForMonth,
  supabase,
} from "@fanion/shared";

// ──────────────────────────────────────────────────────────────────────────────
// Types locaux
// ──────────────────────────────────────────────────────────────────────────────

interface PrimaryMonthRecord {
  id: string;
  label: string;
  order_index: number;
  term_id: string;
  termLabel?: string;
}

interface PrimaryDomain {
  id: string;
  code: string;
  name: string;
  order_index: number;
}

interface PrimarySubEvaluation {
  id: string;
  domain_id: string;
  label: string;
  order_index: number;
}

interface PrimaryScale {
  id: string;
  sub_evaluation_id: string;
  max_score: number;
}

interface ClassSubjectItem extends SubjectRecord {
  coefficient: number;
  groupLabel?: string;
}

// score map primaire : student_id → sub_evaluation_id → score
type PrimaryGradeMap = Record<string, Record<string, number>>;

// matrice collège : student_id → subject_id → raw input string
type CollegeGradesMatrix = Record<string, Record<string, string>>;

interface AdminGradesPageProps {
  userRole?: string;
}

// ──────────────────────────────────────────────────────────────────────────────
// Composant principal
// ──────────────────────────────────────────────────────────────────────────────

export const AdminGradesPage: React.FC<AdminGradesPageProps> = () => {
  // ── Sélection de classe ────────────────────────────────────────────────────
  const [classes, setClasses] = useState<ClassRecord[]>([]);
  const [selectedClassId, setSelectedClassId] = useSelectionPersistence<string>("adminGradeClassId", "");

  // ── Collège : Séquence, Matières de la classe, Notes (Bordereau) & Compétences
  const [classSubjects, setClassSubjects] = useState<ClassSubjectItem[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRecord[]>([]);
  const [sequences, setSequences] = useState<SequenceRecord[]>([]);
  const [selectedSequenceId, setSelectedSequenceId] = useSelectionPersistence<string>("adminGradeSequenceId", "");
  const [students, setStudents] = useState<any[]>([]);
  const [activeCollegeTab, setActiveCollegeTab] = useState<"grades" | "competencies">("grades");

  const [gradesMatrix, setGradesMatrix] = useState<CollegeGradesMatrix>({});
  const [initialGradesMatrix, setInitialGradesMatrix] = useState<CollegeGradesMatrix>({});
  const [savedCellsMap, setSavedCellsMap] = useState<Record<string, boolean>>({});

  const [competenciesMap, setCompetenciesMap] = useState<Record<string, string>>({});
  const [initialCompetenciesMap, setInitialCompetenciesMap] = useState<Record<string, string>>({});
  const [savedCompetenciesMap, setSavedCompetenciesMap] = useState<Record<string, boolean>>({});

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // ── Primaire APC : Mois + Structure ───────────────────────────────────────
  const [primaryMonths, setPrimaryMonths] = useState<PrimaryMonthRecord[]>([]);
  const [selectedMonthId, setSelectedMonthId] = useSelectionPersistence<string>("adminGradePrimaryMonthId", "");
  const [primaryDomains, setPrimaryDomains] = useState<PrimaryDomain[]>([]);
  const [primarySubEvals, setPrimarySubEvals] = useState<PrimarySubEvaluation[]>([]);
  const [primaryScales, setPrimaryScales] = useState<PrimaryScale[]>([]);
  const [primaryGradeMap, setPrimaryGradeMap] = useState<PrimaryGradeMap>({});
  const [primaryEvalId, setPrimaryEvalId] = useState<string>("");
  const [savingPrimaryCell, setSavingPrimaryCell] = useState<string | null>(null);
  const [savedPrimaryCell, setSavedPrimaryCell] = useState<string | null>(null);

  // ── État global ────────────────────────────────────────────────────────────
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingGrades, setLoadingGrades] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── Détecter si la classe est primaire (via division) ─────────────────────
  const [isPrimaryClass, setIsPrimaryClass] = useState(false);

  // ──────────────────────────────────────────────────────────────────────────
  // 1. Chargement initial : utilisateur, classes + séquences
  // ──────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const init = async () => {
      try {
        setLoadingInitial(true);
        setError(null);

        const [sessionRes, cls, seqs] = await Promise.all([
          supabase.auth.getSession(),
          listClasses(),
          listSequences(),
        ]);
        setCurrentUserId(sessionRes.data?.session?.user?.id || null);
        setClasses(cls);
        setSequences(seqs);

        let currentClassId = selectedClassId;
        if (!currentClassId || !cls.some((c) => c.id === currentClassId)) {
          if (cls.length > 0) {
            currentClassId = cls[0].id;
            setSelectedClassId(cls[0].id);
          }
        }

        if (seqs.length > 0 && (!selectedSequenceId || !seqs.some((s) => s.id === selectedSequenceId))) {
          setSelectedSequenceId(seqs[0].id);
        }

        if (currentClassId) {
          await fetchSubjectsAndDetectDivision(currentClassId, cls);
        }
      } catch (err: any) {
        setError(err.message || "Erreur chargement des données initiales.");
      } finally {
        setLoadingInitial(false);
      }
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ──────────────────────────────────────────────────────────────────────────
  // 2. Détecter la division et charger les matières / mois
  // ──────────────────────────────────────────────────────────────────────────
  const fetchSubjectsAndDetectDivision = async (classId: string, allClasses?: ClassRecord[]) => {
    const clsList = allClasses || classes;
    const targetClass = clsList.find((c) => c.id === classId) as any;

    let divisionName = "";
    if (targetClass?.division_id) {
      const { data: div } = await supabase
        .from("divisions")
        .select("nom")
        .eq("id", targetClass.division_id)
        .maybeSingle();
      divisionName = ((div as any)?.nom || "").toLowerCase();
    }

    const isPrim = divisionName.includes("primaire") || divisionName.includes("primary");
    setIsPrimaryClass(isPrim);

    if (isPrim) {
      await fetchPrimaryData(classId, targetClass?.level || "");
    } else {
      const [coeffs, allSubs, classAssigns] = await Promise.all([
        listCoefficients(classId),
        listSubjects(targetClass?.division_id),
        listAssignments({ classId }).catch(() => [] as AssignmentRecord[]),
      ]);
      setAssignments(classAssigns);

      if (coeffs.length > 0) {
        const mapped: ClassSubjectItem[] = coeffs
          .map((c): ClassSubjectItem | null => {
            const sub = c.subjects || allSubs.find((s) => s.id === c.subject_id);
            if (!sub) return null;
            return {
              ...sub,
              coefficient: c.coefficient,
              groupLabel: c.subject_groups?.label,
            };
          })
          .filter((s): s is ClassSubjectItem => s !== null);
        setClassSubjects(mapped);
      } else {
        setClassSubjects(allSubs.map((s) => ({ ...s, coefficient: 1 })));
      }
    }
  };

  const fetchPrimaryData = async (_classId: string, level: string) => {
    try {
      const { data: activeYear } = await supabase
        .from("school_years")
        .select("id")
        .eq("is_active", true)
        .maybeSingle();

      let yearId = activeYear?.id;
      if (!yearId) {
        const { data: latestYear } = await supabase
          .from("school_years")
          .select("id")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        yearId = latestYear?.id;
      }

      let months = await listPrimaryMonths(yearId);
      if (months.length === 0 && yearId) {
        months = await listPrimaryMonths();
      }
      setPrimaryMonths(months);

      if (months.length > 0) {
        const currentMonth = months.find((m) => m.id === selectedMonthId) ? selectedMonthId : months[0].id;
        setSelectedMonthId(currentMonth);
      }

      const { domains, subEvaluations, scales } = await listPrimaryApcStructure(level);
      setPrimaryDomains(domains);
      setPrimarySubEvals(subEvaluations);
      setPrimaryScales(scales);
    } catch (err: any) {
      console.error("Erreur chargement données primaire:", err);
      setError("Impossible de charger la structure APC du primaire.");
    }
  };

  // ──────────────────────────────────────────────────────────────────────────
  // 3a. COLLÈGE : Charger élèves + toutes les notes + toutes les compétences
  // ──────────────────────────────────────────────────────────────────────────
  const fetchCollegeBordereau = useCallback(async (classId: string, sequenceId: string) => {
    try {
      setLoadingGrades(true);
      setError(null);
      setSuccessMessage(null);

      const [fullStudents, gradesData, compsData] = await Promise.all([
        listStudents({ classId, status: "active" }),
        listGrades({ class_id: classId, sequence_id: sequenceId }),
        listSequenceCompetencies(classId, sequenceId),
      ]);

      setStudents(fullStudents);

      const matrix: CollegeGradesMatrix = {};
      fullStudents.forEach((st) => {
        matrix[st.id] = {};
      });
      gradesData.forEach((g: GradeRecord) => {
        if (!matrix[g.student_id]) matrix[g.student_id] = {};
        matrix[g.student_id][g.subject_id] = String(g.score);
      });

      const matrixClone: CollegeGradesMatrix = {};
      Object.keys(matrix).forEach((sid) => {
        matrixClone[sid] = { ...matrix[sid] };
      });

      setGradesMatrix(matrix);
      setInitialGradesMatrix(matrixClone);
      setSavedCellsMap({});

      const cMap: Record<string, string> = {};
      compsData.forEach((c) => {
        cMap[c.subject_id] = c.description || "";
      });
      setCompetenciesMap(cMap);
      setInitialCompetenciesMap({ ...cMap });
      setSavedCompetenciesMap({});
    } catch (err: any) {
      setError(err.message || "Impossible de charger le bordereau de notes.");
    } finally {
      setLoadingGrades(false);
    }
  }, []);

  useEffect(() => {
    if (!isPrimaryClass && selectedClassId && selectedSequenceId) {
      fetchCollegeBordereau(selectedClassId, selectedSequenceId);
    }
  }, [isPrimaryClass, selectedClassId, selectedSequenceId, fetchCollegeBordereau]);

  // ──────────────────────────────────────────────────────────────────────────
  // 3b. PRIMAIRE : Charger élèves + notes APC quand classe ou mois change
  // ──────────────────────────────────────────────────────────────────────────
  const loadPrimaryGradesForMonth = useCallback(async () => {
    if (!isPrimaryClass || !selectedClassId || !selectedMonthId) return;

    try {
      setLoadingGrades(true);
      setError(null);

      const fullStudents = await listStudents({ classId: selectedClassId, status: "active" });
      setStudents(fullStudents);

      if (fullStudents.length === 0) {
        setPrimaryGradeMap({});
        return;
      }

      const evalId = await getOrCreatePrimaryEvaluationForMonth(selectedMonthId);
      setPrimaryEvalId(evalId);

      const studentIds = fullStudents.map((s) => s.id);
      const grades = await listPrimaryGrades(evalId, studentIds);

      const gMap: PrimaryGradeMap = {};
      fullStudents.forEach((s) => { gMap[s.id] = {}; });
      grades.forEach((g) => {
        if (!gMap[g.student_id]) gMap[g.student_id] = {};
        gMap[g.student_id][g.sub_evaluation_id] = g.score;
      });
      setPrimaryGradeMap(gMap);
    } catch (err: any) {
      console.error("Erreur chargement notes primaire:", err);
      setError(err.message || "Impossible de charger les notes APC du primaire.");
    } finally {
      setLoadingGrades(false);
    }
  }, [isPrimaryClass, selectedClassId, selectedMonthId]);

  useEffect(() => {
    if (isPrimaryClass && selectedClassId && selectedMonthId) {
      loadPrimaryGradesForMonth();
    }
  }, [isPrimaryClass, selectedClassId, selectedMonthId, loadPrimaryGradesForMonth]);

  // ──────────────────────────────────────────────────────────────────────────
  // 4. Calculs et Handlers Collège (Bordereau + Compétences)
  // ──────────────────────────────────────────────────────────────────────────
  const normalizeCellChange = (oldRaw: string | undefined, newRaw: string | undefined): boolean => {
    const oldStr = (oldRaw ?? "").trim();
    const newStr = (newRaw ?? "").trim();
    if (oldStr === newStr) return false;
    if (oldStr !== "" && newStr !== "") {
      const oldNum = Number(oldStr);
      const newNum = Number(newStr);
      if (!isNaN(oldNum) && !isNaN(newNum) && oldNum === newNum) return false;
    }
    return true;
  };

  const pendingGradeChanges = useMemo(() => {
    const changes: { studentId: string; subjectId: string; oldStr: string; newStr: string }[] = [];
    students.forEach((s) => {
      classSubjects.forEach((sub) => {
        const oldStr = initialGradesMatrix[s.id]?.[sub.id] ?? "";
        const newStr = gradesMatrix[s.id]?.[sub.id] ?? "";
        if (normalizeCellChange(oldStr, newStr)) {
          changes.push({ studentId: s.id, subjectId: sub.id, oldStr, newStr });
        }
      });
    });
    return changes;
  }, [students, classSubjects, initialGradesMatrix, gradesMatrix]);

  const pendingCompetencyChanges = useMemo(() => {
    const changes: { subjectId: string; oldDesc: string; newDesc: string }[] = [];
    classSubjects.forEach((sub) => {
      const oldDesc = (initialCompetenciesMap[sub.id] ?? "").trim();
      const newDesc = (competenciesMap[sub.id] ?? "").trim();
      if (oldDesc !== newDesc) {
        changes.push({ subjectId: sub.id, oldDesc, newDesc });
      }
    });
    return changes;
  }, [classSubjects, initialCompetenciesMap, competenciesMap]);

  const totalPendingCount = pendingGradeChanges.length + pendingCompetencyChanges.length;
  const hasPendingChanges = totalPendingCount > 0;

  const filledCompetenciesCount = useMemo(() => {
    return classSubjects.filter((sub) => (competenciesMap[sub.id] ?? "").trim().length > 0).length;
  }, [classSubjects, competenciesMap]);

  const handleClassChange = async (newClassId: string) => {
    if (!isPrimaryClass && hasPendingChanges) {
      const proceed = window.confirm(
        "Vous avez des modifications non enregistrées. Changer de classe annulera ces modifications. Continuer ?"
      );
      if (!proceed) return;
    }

    setSelectedClassId(newClassId);
    setStudents([]);
    setGradesMatrix({});
    setInitialGradesMatrix({});
    setCompetenciesMap({});
    setInitialCompetenciesMap({});
    setPrimaryGradeMap({});
    setPrimaryEvalId("");
    setError(null);
    setSuccessMessage(null);
    await fetchSubjectsAndDetectDivision(newClassId);
  };

  const handleSequenceChange = (newSeqId: string) => {
    if (hasPendingChanges) {
      const proceed = window.confirm(
        "Vous avez des modifications non enregistrées. Changer de séquence annulera ces modifications. Continuer ?"
      );
      if (!proceed) return;
    }
    setSelectedSequenceId(newSeqId);
  };

  const handleCellScoreChange = (studentId: string, subjectId: string, valueStr: string) => {
    setSuccessMessage(null);
    setError(null);
    setGradesMatrix((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {}),
        [subjectId]: valueStr,
      },
    }));
  };

  const handleCompetencyChange = (subjectId: string, description: string) => {
    setSuccessMessage(null);
    setError(null);
    setCompetenciesMap((prev) => ({
      ...prev,
      [subjectId]: description,
    }));
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      const next = document.querySelector<HTMLInputElement>(
        `input[data-grade-row="${rowIdx + 1}"][data-grade-col="${colIdx}"]`
      );
      next?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = document.querySelector<HTMLInputElement>(
        `input[data-grade-row="${rowIdx - 1}"][data-grade-col="${colIdx}"]`
      );
      prev?.focus();
    }
  };

  const computeStudentLiveAverage = (studentId: string): string => {
    const row = gradesMatrix[studentId];
    if (!row) return "NC";
    let totalPoints = 0;
    let totalCoefs = 0;
    for (const sub of classSubjects) {
      const raw = (row[sub.id] ?? "").trim();
      if (raw === "") continue;
      const num = Number(raw);
      if (!isNaN(num) && num >= 0 && num <= 20) {
        totalPoints += num * sub.coefficient;
        totalCoefs += sub.coefficient;
      }
    }
    if (totalCoefs === 0) return "NC";
    return (totalPoints / totalCoefs).toFixed(2);
  };

  const getTeacherForSubject = (subjectId: string): string => {
    const match = assignments.find((a) => a.subject_id === subjectId);
    return match?.profiles?.full_name || "Non assigné";
  };

  const handleSaveAllCollege = async () => {
    if (!selectedClassId || !selectedSequenceId) return;
    setError(null);
    setSuccessMessage(null);

    if (!hasPendingChanges) {
      setSuccessMessage("Toutes les notes et compétences sont déjà à jour.");
      setTimeout(() => setSuccessMessage(null), 3000);
      return;
    }

    // Valider toutes les notes modifiées
    const toUpsert: UpsertGradeInput[] = [];
    const toDelete: { studentId: string; subjectId: string }[] = [];

    for (const change of pendingGradeChanges) {
      const trimmed = change.newStr.trim();
      if (trimmed === "") {
        if (change.oldStr.trim() !== "") {
          toDelete.push({ studentId: change.studentId, subjectId: change.subjectId });
        }
      } else {
        const val = Number(trimmed.replace(",", "."));
        if (isNaN(val) || val < 0 || val > 20) {
          const st = students.find((s) => s.id === change.studentId);
          const sub = classSubjects.find((sb) => sb.id === change.subjectId);
          setError(
            `Note invalide pour ${st?.last_name || ""} ${st?.first_name || ""} en ${sub?.name || "Matière"} ("${change.newStr}"). La note doit être entre 0 et 20.`
          );
          return;
        }
        toUpsert.push({
          student_id: change.studentId,
          subject_id: change.subjectId,
          sequence_id: selectedSequenceId,
          score: val,
        });
      }
    }

    try {
      setSubmitting(true);

      // 1. Enregistrement groupé des notes modifiées
      if (toUpsert.length > 0) {
        await upsertGradesBatch(toUpsert);
      }

      // 2. Suppression des notes vidées
      for (const del of toDelete) {
        await deleteGradeByCriteria(del.studentId, del.subjectId, selectedSequenceId);
      }

      // 3. Enregistrement des compétences évaluées modifiées
      for (const comp of pendingCompetencyChanges) {
        if (comp.newDesc === "") {
          await deleteSequenceCompetency(selectedClassId, comp.subjectId, selectedSequenceId);
        } else {
          await upsertSequenceCompetency(
            selectedClassId,
            comp.subjectId,
            selectedSequenceId,
            comp.newDesc,
            currentUserId || undefined
          );
        }
      }

      // 4. Synchroniser l'état initial avec les valeurs enregistrées
      const normalizedMatrix: CollegeGradesMatrix = {};
      students.forEach((s) => {
        normalizedMatrix[s.id] = { ...(gradesMatrix[s.id] || {}) };
      });
      toUpsert.forEach((item) => {
        if (!normalizedMatrix[item.student_id]) normalizedMatrix[item.student_id] = {};
        normalizedMatrix[item.student_id][item.subject_id] = String(item.score);
      });
      toDelete.forEach((item) => {
        if (normalizedMatrix[item.studentId]) {
          delete normalizedMatrix[item.studentId][item.subjectId];
        }
      });

      const clonedInitial: CollegeGradesMatrix = {};
      Object.keys(normalizedMatrix).forEach((sid) => {
        clonedInitial[sid] = { ...normalizedMatrix[sid] };
      });
      setGradesMatrix(normalizedMatrix);
      setInitialGradesMatrix(clonedInitial);

      const newSavedCells: Record<string, boolean> = {};
      pendingGradeChanges.forEach((c) => {
        newSavedCells[`${c.studentId}_${c.subjectId}`] = true;
      });
      setSavedCellsMap(newSavedCells);

      const nextComps: Record<string, string> = {};
      classSubjects.forEach((sub) => {
        const val = (competenciesMap[sub.id] ?? "").trim();
        if (val) nextComps[sub.id] = val;
      });
      setCompetenciesMap(nextComps);
      setInitialCompetenciesMap({ ...nextComps });

      const newSavedComps: Record<string, boolean> = {};
      pendingCompetencyChanges.forEach((c) => {
        newSavedComps[c.subjectId] = true;
      });
      setSavedCompetenciesMap(newSavedComps);

      setTimeout(() => {
        setSavedCellsMap({});
        setSavedCompetenciesMap({});
      }, 3000);

      setSuccessMessage("Notes et compétences enregistrées avec succès !");
      setTimeout(() => {
        setSuccessMessage(null);
      }, 5000);
    } catch (err: any) {
      console.error("Erreur enregistrement notes/compétences direction:", err);
      setError(err.message || "Erreur lors de l'enregistrement.");
    } finally {
      setSubmitting(false);
    }
  };

  // ──────────────────────────────────────────────────────────────────────────
  // 5. Handlers Primaire APC
  // ──────────────────────────────────────────────────────────────────────────
  const handlePrimaryScoreChange = (studentId: string, subEvalId: string, valueStr: string) => {
    const trimmed = valueStr.trim();
    setPrimaryGradeMap((prev) => {
      const studentMap = { ...(prev[studentId] || {}) };
      if (trimmed === "") {
        delete studentMap[subEvalId];
      } else {
        const val = parseFloat(trimmed);
        if (!isNaN(val)) {
          studentMap[subEvalId] = val;
        }
      }
      return { ...prev, [studentId]: studentMap };
    });
  };

  const handlePrimaryScoreBlur = async (studentId: string, subEvalId: string) => {
    if (!primaryEvalId) return;
    const score = primaryGradeMap[studentId]?.[subEvalId];
    const cellKey = `${studentId}_${subEvalId}`;

    if (score === undefined || isNaN(score)) {
      try {
        setSavingPrimaryCell(cellKey);
        await deletePrimaryGradeByCriteria(studentId, subEvalId, primaryEvalId);
        setSavedPrimaryCell(cellKey);
        setTimeout(() => { setSavedPrimaryCell(null); }, 1500);
      } catch (err: any) {
        console.error("Erreur suppression note APC:", err);
      } finally {
        setSavingPrimaryCell(null);
      }
      return;
    }

    const scale = primaryScales.find((s) => s.sub_evaluation_id === subEvalId);
    const maxScore = scale?.max_score ?? 10;

    if (score < 0 || score > maxScore) {
      setError(`La note doit être entre 0 et ${maxScore}.`);
      return;
    }

    try {
      setSavingPrimaryCell(cellKey);
      setError(null);
      await upsertPrimaryGrade(studentId, subEvalId, primaryEvalId, score);
      setSavedPrimaryCell(cellKey);
      setTimeout(() => { setSavedPrimaryCell(null); }, 1500);
    } catch (err: any) {
      setError(err.message || "Erreur lors de la sauvegarde de la note APC.");
    } finally {
      setSavingPrimaryCell(null);
    }
  };

  const getDomainTotal = (studentId: string, domain: PrimaryDomain) => {
    const subs = primarySubEvals.filter((se) => se.domain_id === domain.id);
    let total = 0;
    let maxTotal = 0;
    subs.forEach((sub) => {
      const scale = primaryScales.find((s) => s.sub_evaluation_id === sub.id);
      const max = scale?.max_score ?? 0;
      const score = primaryGradeMap[studentId]?.[sub.id] ?? 0;
      total += score;
      maxTotal += max;
    });
    return { total, maxTotal };
  };

  // ──────────────────────────────────────────────────────────────────────────
  // 6. Données contextuelles
  // ──────────────────────────────────────────────────────────────────────────
  const currentSequence = sequences.find((s) => s.id === selectedSequenceId);
  const isLockedSequence = !!currentSequence?.is_locked;
  const selectedMonth = primaryMonths.find((m) => m.id === selectedMonthId);

  // ──────────────────────────────────────────────────────────────────────────
  // 7. Rendu
  // ──────────────────────────────────────────────────────────────────────────
  if (loadingInitial) {
    return (
      <div className="py-12 text-center text-slate font-medium text-sm">
        Chargement des classes, matières et séquences...
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-[1600px] mx-auto space-y-5">
      {/* En-tête + Bouton Enregistrer en haut */}
      <div className="sticky top-0 z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-paper/95 backdrop-blur-md border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-display font-bold text-ink">
              Saisie des notes — Direction
            </h1>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-ink text-white">
              Accès Complet Admin
            </span>
            {isPrimaryClass && (
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-700 text-white">
                APC Primaire
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate mt-0.5">
            {isPrimaryClass
              ? "Saisie des évaluations APC par domaine et sous-évaluation pour les classes du primaire"
              : "Bordereau interactif : modifiez directement toutes les matières et les compétences évaluées"}
          </p>
        </div>

        {!isPrimaryClass && (
          <div className="flex items-center gap-3 flex-wrap justify-end">
            {isLockedSequence && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-amber-50 border border-fanion-gold/40 text-amber-900 text-xs font-medium">
                <svg className="w-3.5 h-3.5 text-fanion-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <span className="hidden md:inline">Séquence verrouillée aux enseignants</span>
              </div>
            )}

            {hasPendingChanges && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-100 text-amber-900 text-xs font-bold">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                {totalPendingCount} modification{totalPendingCount > 1 ? "s" : ""}
              </span>
            )}

            <button
              type="button"
              id="btn-save-admin-grades-top"
              disabled={submitting || loadingGrades || students.length === 0}
              onClick={handleSaveAllCollege}
              className={`px-5 py-2.5 rounded text-xs sm:text-sm font-bold shadow-sm transition-all flex items-center justify-center gap-2 ${
                hasPendingChanges
                  ? "bg-fanion-green hover:bg-emerald-700 text-white cursor-pointer ring-2 ring-emerald-500/30"
                  : "bg-ink hover:bg-opacity-90 text-white cursor-pointer"
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {submitting ? (
                <>
                  <svg className="w-4 h-4 animate-spin text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  <span>Enregistrement...</span>
                </>
              ) : (
                <>
                  <SaveIcon className="w-4 h-4 text-white" />
                  <span>Enregistrer</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-signal-red/30 text-signal-red text-xs sm:text-sm rounded font-medium flex items-center gap-2">
          <AlertTriangleIcon className="w-4 h-4 text-signal-red flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-fanion-green text-xs sm:text-sm rounded font-medium flex items-center gap-2">
          <CheckCircleIcon className="w-4 h-4 text-fanion-green flex-shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* ── Barre de Sélection (Classe + Séquence/Mois) ────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-white border border-line rounded p-4 shadow-sm">
        {/* Classe */}
        <div>
          <label className="block text-xs font-semibold text-slate uppercase mb-1">Classe</label>
          <select
            value={selectedClassId}
            onChange={(e) => handleClassChange(e.target.value)}
            className="w-full px-3 py-2 border border-line rounded focus:outline-none focus:ring-1 focus:ring-ink bg-paper text-sm font-medium"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.level})
              </option>
            ))}
          </select>
        </div>

        {isPrimaryClass ? (
          /* Primaire : sélecteur de Mois */
          <div>
            <label className="block text-xs font-semibold text-slate uppercase mb-1">Mois</label>
            {primaryMonths.length === 0 ? (
              <div className="px-3 py-2 border border-amber-300 rounded text-xs text-amber-800 bg-amber-50">
                Aucun mois configuré — exécutez la migration 024 dans Supabase
              </div>
            ) : (
              <select
                value={selectedMonthId}
                onChange={(e) => setSelectedMonthId(e.target.value)}
                className="w-full px-3 py-2 border border-emerald-400 rounded focus:outline-none focus:ring-1 focus:ring-emerald-600 bg-paper text-sm font-medium"
              >
                {primaryMonths.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}{m.termLabel ? ` — ${m.termLabel}` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          /* Collège : Séquence uniquement (toutes les matières s'affichent en bordereau) */
          <div>
            <label className="block text-xs font-semibold text-slate uppercase mb-1">Séquence</label>
            <select
              value={selectedSequenceId}
              onChange={(e) => handleSequenceChange(e.target.value)}
              className="w-full px-3 py-2 border border-line rounded focus:outline-none focus:ring-1 focus:ring-ink bg-paper text-sm font-medium"
            >
              {sequences.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} {s.is_locked ? "(Verrouillée)" : ""}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ── Onglets Collège : Bordereau des notes vs Compétences évaluées ──────── */}
      {!isPrimaryClass && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 bg-white border border-line rounded shadow-sm">
            <button
              type="button"
              id="tab-admin-grades-matrix"
              onClick={() => setActiveCollegeTab("grades")}
              className={`px-4 py-2 rounded text-xs sm:text-sm font-semibold transition flex items-center gap-2 ${
                activeCollegeTab === "grades"
                  ? "bg-ink text-white"
                  : "text-slate hover:text-ink hover:bg-paper"
              }`}
            >
              <span>Bordereau de notes ({classSubjects.length} matières)</span>
              {pendingGradeChanges.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-ink">
                  {pendingGradeChanges.length}
                </span>
              )}
            </button>
            <button
              type="button"
              id="tab-admin-competencies"
              onClick={() => setActiveCollegeTab("competencies")}
              className={`px-4 py-2 rounded text-xs sm:text-sm font-semibold transition flex items-center gap-2 ${
                activeCollegeTab === "competencies"
                  ? "bg-ink text-white"
                  : "text-slate hover:text-ink hover:bg-paper"
              }`}
            >
              <span>Compétences évaluées ({filledCompetenciesCount}/{classSubjects.length})</span>
              {pendingCompetencyChanges.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-ink">
                  {pendingCompetencyChanges.length}
                </span>
              )}
            </button>
          </div>

          <span className="text-[11px] text-slate">
            Astuce : cliquez sur une note (ex : 0) et saisissez directement la nouvelle note, puis cliquez sur <strong>Enregistrer</strong> en haut.
          </span>
        </div>
      )}

      {/* ── Corps : Notes ou Compétences ──────────────────────────────────────── */}
      {loadingGrades ? (
        <div className="py-8 text-center text-slate text-xs sm:text-sm">
          Chargement des élèves, des notes et des compétences...
        </div>
      ) : students.length === 0 && (!isPrimaryClass && activeCollegeTab === "grades" || isPrimaryClass) ? (
        <div className="p-8 text-center bg-white border border-line rounded text-slate text-sm">
          Aucun élève actif trouvé dans cette classe.
        </div>
      ) : isPrimaryClass ? (
        /* ─── PRIMAIRE : Grille APC par Domaine ────────────────────────────── */
        <div className="space-y-6">
          {selectedMonth && (
            <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 border border-emerald-200 rounded text-sm text-emerald-800 font-medium">
              <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              <span>Période : <strong>{selectedMonth.label}</strong>{selectedMonth.termLabel ? ` — ${selectedMonth.termLabel}` : ""}</span>
              <span className="ml-auto text-xs text-emerald-600 font-normal">Sauvegarde automatique à chaque champ</span>
            </div>
          )}

          {primaryDomains.length === 0 ? (
            <div className="p-8 text-center bg-white border border-line rounded text-slate text-sm">
              Aucun domaine APC configuré. Veuillez contacter l'administration.
            </div>
          ) : (
            primaryDomains.map((domain) => {
              const domainSubs = primarySubEvals.filter((se) => se.domain_id === domain.id);
              if (domainSubs.length === 0) return null;

              return (
                <div key={domain.id} className="bg-white border border-line rounded shadow-sm overflow-hidden">
                  <div className="px-4 py-3 bg-ink text-white flex items-center justify-between">
                    <div>
                      <span className="font-mono text-xs font-bold opacity-70 mr-2">{domain.code}</span>
                      <span className="font-display font-bold text-sm">{domain.name}</span>
                    </div>
                    <span className="text-[10px] font-mono opacity-60 uppercase tracking-wider">
                      {domainSubs.length} sous-évaluation(s)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-line bg-paper text-xs font-semibold text-slate uppercase tracking-wider">
                          <th className="px-4 py-2 w-8 text-center">N°</th>
                          <th className="px-4 py-2">Élève</th>
                          {domainSubs.map((sub) => {
                            const scale = primaryScales.find((s) => s.sub_evaluation_id === sub.id);
                            return (
                              <th key={sub.id} className="px-3 py-2 text-center min-w-[100px]">
                                <div className="text-[10px] leading-tight">{sub.label}</div>
                                <div className="text-[10px] font-normal opacity-60">/{scale?.max_score ?? "?"}</div>
                              </th>
                            );
                          })}
                          <th className="px-3 py-2 text-center min-w-[80px]">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line/60 text-sm">
                        {students.map((student, idx) => {
                          const { total, maxTotal } = getDomainTotal(student.id, domain);
                          return (
                            <tr key={student.id} className="hover:bg-paper/30 transition">
                              <td className="px-4 py-2 text-center text-xs font-mono text-slate">{idx + 1}</td>
                              <td className="px-4 py-2">
                                <div className="font-semibold text-sm text-ink leading-tight">
                                  {student.last_name} {student.first_name}
                                </div>
                                <div className="text-[11px] font-mono text-slate">{student.matricule || "—"}</div>
                              </td>

                              {domainSubs.map((sub) => {
                                const scale = primaryScales.find((s) => s.sub_evaluation_id === sub.id);
                                const maxScore = scale?.max_score ?? 10;
                                const score = primaryGradeMap[student.id]?.[sub.id];
                                const cellKey = `${student.id}_${sub.id}`;
                                const isSaving = savingPrimaryCell === cellKey;
                                const isSaved = savedPrimaryCell === cellKey;

                                return (
                                  <td key={sub.id} className="px-3 py-2 text-center">
                                    <div className="relative flex items-center justify-center gap-1">
                                      <input
                                        type="number"
                                        step="0.25"
                                        min="0"
                                        max={maxScore}
                                        inputMode="decimal"
                                        value={score !== undefined ? score : ""}
                                        onFocus={(e) => e.currentTarget.select()}
                                        onChange={(e) => handlePrimaryScoreChange(student.id, sub.id, e.target.value)}
                                        onBlur={() => handlePrimaryScoreBlur(student.id, sub.id)}
                                        placeholder={`/${maxScore}`}
                                        className={`w-20 px-2 py-1.5 border rounded text-right font-mono font-bold text-xs bg-paper focus:outline-none focus:ring-1 transition ${
                                          isSaved ? "border-emerald-400 focus:ring-emerald-500" : "border-line focus:ring-ink"
                                        }`}
                                      />
                                      {isSaving && (
                                        <span className="absolute -right-4 top-1/2 -translate-y-1/2">
                                          <svg className="w-3 h-3 text-fanion-gold animate-spin" fill="none" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                                          </svg>
                                        </span>
                                      )}
                                      {isSaved && !isSaving && (
                                        <span className="absolute -right-4 top-1/2 -translate-y-1/2">
                                          <CheckIcon className="w-3 h-3 text-emerald-600" />
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                );
                              })}

                              <td className="px-3 py-2 text-center">
                                <span className={`inline-block px-2 py-1 rounded font-mono font-bold text-xs ${
                                  maxTotal > 0 && total / maxTotal >= 0.6
                                    ? "bg-emerald-50 text-emerald-700"
                                    : maxTotal > 0 && total / maxTotal >= 0.4
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-red-50 text-red-700"
                                }`}>
                                  {total.toFixed(1)}/{maxTotal}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : activeCollegeTab === "competencies" ? (
        /* ─── COLLÈGE : Espace dédié aux Compétences Évaluées par Matière ──── */
        <div className="bg-white border border-line rounded shadow-sm overflow-hidden">
          <div className="p-4 border-b border-line bg-paper/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink uppercase tracking-wide">
                Compétences évaluées par matière — {currentSequence?.label || "Séquence"}
              </h2>
              <p className="text-xs text-slate mt-0.5">
                Remplissez ou modifiez directement la compétence évaluée de chaque matière. Ces descriptions apparaissent sur les bulletins.
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-slate">
              {filledCompetenciesCount}/{classSubjects.length} renseignée(s)
            </span>
          </div>

          {classSubjects.length === 0 ? (
            <div className="p-8 text-center text-slate text-sm">
              Aucune matière configurée pour cette classe. Configurez d'abord les coefficients.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {classSubjects.map((sub, idx) => {
                const desc = competenciesMap[sub.id] ?? "";
                const initialDesc = initialCompetenciesMap[sub.id] ?? "";
                const isDirty = desc.trim() !== initialDesc.trim();
                const isSaved = !!savedCompetenciesMap[sub.id];
                const teacherName = getTeacherForSubject(sub.id);

                return (
                  <div
                    key={sub.id}
                    className={`p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-start transition-colors ${
                      isDirty ? "bg-amber-50/40" : isSaved ? "bg-emerald-50/30" : "hover:bg-paper/30"
                    }`}
                  >
                    <div className="lg:col-span-4 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-slate">#{idx + 1}</span>
                        {sub.groupLabel && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate/10 text-ink">
                            Gr. {sub.groupLabel}
                          </span>
                        )}
                        <h3 className="text-sm font-bold text-ink">{sub.name}</h3>
                        <span className="text-[11px] font-mono text-slate">(Coef {sub.coefficient})</span>
                      </div>
                      <p className="text-xs text-slate">
                        Enseignant : <span className="font-medium text-ink">{teacherName}</span>
                      </p>
                      {isDirty && (
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-200 text-amber-900">
                          Modifié
                        </span>
                      )}
                      {isSaved && !isDirty && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-fanion-green">
                          <CheckIcon className="w-3.5 h-3.5" /> Enregistrée
                        </span>
                      )}
                    </div>

                    <div className="lg:col-span-8">
                      <textarea
                        rows={2}
                        maxLength={300}
                        value={desc}
                        onChange={(e) => handleCompetencyChange(sub.id, e.target.value)}
                        placeholder="Ex : Résoudre des problèmes de proportionnalité et justifier les étapes de calcul"
                        className={`w-full px-3 py-2 border rounded text-sm bg-paper focus:outline-none focus:ring-1 resize-none leading-snug ${
                          isDirty
                            ? "border-amber-400 focus:ring-amber-500 bg-amber-50/30"
                            : isSaved
                            ? "border-emerald-400 focus:ring-emerald-500"
                            : "border-line focus:ring-ink"
                        }`}
                      />
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[10px] text-slate/70">
                          Laissez vide pour utiliser la mention par défaut sur le bulletin.
                        </span>
                        <span className="text-[10px] font-mono text-slate/70">{desc.length}/300</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ─── COLLÈGE : Bordereau de Saisie Matriciel (Toutes Matières à la fois) ─── */
        <div className="bg-white border border-line rounded shadow-sm overflow-hidden">
          <div className="p-3 sm:p-4 border-b border-line bg-paper/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate uppercase tracking-wider">
                {students.length} Élève(s) &bull; {classSubjects.length} Matière(s) — Bordereau de saisie directe
              </span>
              <p className="text-[11px] text-slate mt-0.5">
                Toutes les matières sont modifiables directement dans le tableau. Utilisez les flèches Haut/Bas ou Entrée pour naviguer entre les élèves.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-200 border border-amber-400 inline-block"></span>
                Modifié
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-100 border border-emerald-400 inline-block"></span>
                Enregistré
              </span>
            </div>
          </div>

          {classSubjects.length === 0 ? (
            <div className="p-8 text-center text-slate text-sm">
              Aucune matière configurée pour cette classe. Veuillez d'abord configurer les coefficients de la classe.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[72vh] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-paper shadow-[0_1px_0_0_rgba(0,0,0,0.08)]">
                  <tr className="border-b border-line text-[11px] font-bold text-slate uppercase tracking-wider">
                    <th className="sticky left-0 z-30 bg-paper px-2.5 py-2.5 w-10 text-center border-r border-line/60">
                      N°
                    </th>
                    <th className="sticky left-10 z-30 bg-paper px-3 py-2.5 min-w-[180px] max-w-[220px] border-r border-line shadow-[2px_0_4px_rgba(0,0,0,0.04)]">
                      Élève
                    </th>
                    {classSubjects.map((sub) => {
                      const hasComp = (competenciesMap[sub.id] ?? "").trim().length > 0;
                      const teacherName = getTeacherForSubject(sub.id);
                      return (
                        <th
                          key={sub.id}
                          title={`${sub.name} (Coef ${sub.coefficient}) — Enseignant : ${teacherName}`}
                          className="px-2 py-2 text-center min-w-[84px] border-r border-line/40 align-bottom"
                        >
                          <div className="text-[11px] font-bold text-ink leading-tight line-clamp-2">
                            {sub.name}
                          </div>
                          <div className="mt-0.5 flex items-center justify-center gap-1 text-[10px] font-mono font-normal text-slate">
                            <span>C.{sub.coefficient}</span>
                            <span
                              title={hasComp ? "Compétence évaluée renseignée" : "Compétence non renseignée"}
                              className={`w-1.5 h-1.5 rounded-full inline-block ${
                                hasComp ? "bg-emerald-500" : "bg-slate/30"
                              }`}
                            />
                          </div>
                        </th>
                      );
                    })}
                    <th className="px-3 py-2.5 text-center min-w-[76px] bg-slate/5 text-ink">
                      Moy.
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60 text-sm">
                  {students.map((student, rowIdx) => {
                    const liveAvg = computeStudentLiveAverage(student.id);
                    const avgNum = liveAvg !== "NC" ? parseFloat(liveAvg) : null;

                    return (
                      <tr key={student.id} className="hover:bg-paper/40 transition-colors">
                        <td className="sticky left-0 z-10 bg-white px-2.5 py-2 text-center text-xs font-mono text-slate border-r border-line/60">
                          {rowIdx + 1}
                        </td>
                        <td className="sticky left-10 z-10 bg-white px-3 py-2 border-r border-line shadow-[2px_0_4px_rgba(0,0,0,0.04)]">
                          <div className="font-semibold text-xs sm:text-sm text-ink leading-tight truncate max-w-[200px]">
                            {student.last_name} {student.first_name}
                          </div>
                          <div className="text-[10px] font-mono text-slate">{student.matricule || "—"}</div>
                        </td>

                        {classSubjects.map((sub, colIdx) => {
                          const rawVal = gradesMatrix[student.id]?.[sub.id] ?? "";
                          const initialVal = initialGradesMatrix[student.id]?.[sub.id] ?? "";
                          const isDirty = normalizeCellChange(initialVal, rawVal);
                          const cellKey = `${student.id}_${sub.id}`;
                          const isSaved = !!savedCellsMap[cellKey] && !isDirty;

                          const trimmed = rawVal.trim();
                          const parsed = trimmed !== "" ? Number(trimmed.replace(",", ".")) : null;
                          const isInvalid = parsed !== null && (isNaN(parsed) || parsed < 0 || parsed > 20);

                          return (
                            <td key={sub.id} className="px-1.5 py-1.5 text-center border-r border-line/30">
                              <input
                                type="number"
                                step="0.25"
                                min="0"
                                max="20"
                                inputMode="decimal"
                                data-grade-row={rowIdx}
                                data-grade-col={colIdx}
                                value={rawVal}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => handleCellScoreChange(student.id, sub.id, e.target.value)}
                                onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx)}
                                placeholder="—"
                                className={`w-16 sm:w-[70px] px-1.5 py-1.5 border rounded text-center font-mono font-bold text-xs focus:outline-none focus:ring-1 transition ${
                                  isInvalid
                                    ? "border-red-500 bg-red-50 text-red-700 focus:ring-red-500"
                                    : isDirty
                                    ? "border-amber-400 bg-amber-50/70 text-amber-950 focus:ring-amber-500"
                                    : isSaved
                                    ? "border-emerald-400 bg-emerald-50/50 text-emerald-900 focus:ring-emerald-500"
                                    : "border-line bg-paper text-ink focus:ring-ink"
                                }`}
                              />
                            </td>
                          );
                        })}

                        <td className="px-2.5 py-1.5 text-center bg-slate/5">
                          <span
                            className={`inline-block px-2 py-1 rounded font-mono font-bold text-xs ${
                              avgNum === null
                                ? "text-slate/60"
                                : avgNum >= 15
                                ? "bg-emerald-50 text-emerald-700"
                                : avgNum >= 10
                                ? "bg-blue-50 text-blue-700"
                                : "bg-red-50 text-red-700"
                            }`}
                          >
                            {liveAvg}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminGradesPage;
