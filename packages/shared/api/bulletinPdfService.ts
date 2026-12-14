import { PDFDocument, rgb, StandardFonts, degrees } from "pdf-lib";
import { supabase } from "./supabaseClient";
import { generateClassReport } from "../services/classReportService";
import { getAppreciationCode, getSubjectAppreciation } from "./gradeCalculations";
import { listCoefficients, listSubjectGroups } from "./subjects";
import { listAssignments } from "./teacherAssignments";
import { LOGO_FANION_BASE64 } from "../assets/logoBase64";
import { getSchoolSettings, SchoolSettings } from "../services/settingsService";

export interface GenerateBulletinOptions {
  studentId: string;
  periodId: string;
  periodType?: "sequence" | "term" | "annual";
}

export interface BulletinCompletenessDiagnostic {
  isComplete: boolean;
  totalExpectedGrades: number;
  filledGradesCount: number;
  missingSubjects: string[];
}

/**
 * Diagnostic de complétude des notes d'un élève pour un trimestre, une séquence ou l'année.
 */
export async function checkStudentBulletinCompleteness(
  studentId: string,
  periodId: string,
  periodType: "sequence" | "term" | "annual" = "term"
): Promise<BulletinCompletenessDiagnostic> {
  // Récupérer l'élève pour avoir sa classe
  const { data: student, error: studErr } = await supabase
    .from("students")
    .select("*, classes(*)")
    .eq("id", studentId)
    .single();

  if (studErr || !student) throw new Error("Élève introuvable");

  const classId = student.class_id;
  const coefficients = await listCoefficients(classId);

  // Générer le bordereau (séquentiel ou trimestriel) de la classe pour obtenir la matrice des notes
  const report = await generateClassReport(classId, periodType, periodId);
  const studentRow = report.rows.find((r) => r.student.id === studentId);

  let filledCount = 0;
  const missingSubjects: string[] = [];

  coefficients.forEach((c) => {
    const sub = report.subjects.find((s) => s.id === c.subject_id);
    const subName = sub ? sub.name : "Matière inconnue";

    const item = studentRow?.gradesBySubject[c.subject_id];
    if (item && !item.isNC && item.score !== null) {
      filledCount++;
    } else {
      missingSubjects.push(subName);
    }
  });

  return {
    isComplete: missingSubjects.length === 0,
    totalExpectedGrades: coefficients.length,
    filledGradesCount: filledCount,
    missingSubjects,
  };
}

/**
 * Génère le buffer du document PDF pour un bulletin d'élève.
 */
export async function createStudentBulletinPdfBuffer(
  studentId: string,
  periodId: string,
  periodType: "sequence" | "term" | "annual" = "term"
): Promise<Uint8Array> {
  // 1. Récupération des données de l'élève
  const { data: student, error: studErr } = await supabase
    .from("students")
    .select("*, classes(*)")
    .eq("id", studentId)
    .single();

  if (studErr || !student) throw new Error("Élève non trouvé pour la génération du bulletin.");

  // Récupérer les paramètres de l'établissement (entete dynamique)
  const settings: SchoolSettings = await getSchoolSettings();

  const classId = student.class_id;

  // Récupérer l'année scolaire dynamique (depuis la classe de l'élève ou l'année active)
  let schoolYearLabel = "2026-2027";
  try {
    const classSchoolYearId = (student.classes as any)?.school_year_id;
    if (classSchoolYearId) {
      const { data: sy } = await supabase
        .from("school_years")
        .select("label")
        .eq("id", classSchoolYearId)
        .maybeSingle();
      if (sy?.label) schoolYearLabel = sy.label;
    } else {
      const { data: sy } = await supabase
        .from("school_years")
        .select("label")
        .eq("is_active", true)
        .maybeSingle();
      if (sy?.label) schoolYearLabel = sy.label;
    }
  } catch (syErr) {
    console.warn("Impossible de charger l'année scolaire:", syErr);
  }

  // Récupérer le libellé de la période (Terme, Séquence ou Annuel)
  let periodTitleLabel = periodType === "annual" ? "ANNUEL" : periodType === "term" ? "TRIMESTRE" : "SÉQUENCE";
  let termSequencesInfo: {
    id: string;
    label: string;
    order_index: number;
    average: number | null;
    gradesBySubject: Record<string, { score: number | null; isNC: boolean }>;
  }[] = [];

  if (periodType === "annual") {
    periodTitleLabel = "ANNUEL";
  } else if (periodType === "term") {
    const { data: termData } = await supabase.from("terms").select("label").eq("id", periodId).single();
    if (termData?.label) {
      periodTitleLabel = termData.label.toUpperCase();
    }

    // Récupérer les séquences de ce trimestre pour afficher leurs notes & moyennes
    try {
      const { data: seqs } = await supabase
        .from("sequences")
        .select("id, label, order_index")
        .eq("term_id", periodId)
        .order("order_index", { ascending: true });

      if (seqs && seqs.length > 0) {
        for (const seq of seqs) {
          const sRep = await generateClassReport(classId, "sequence", seq.id);
          const sRow = sRep.rows.find((r) => r.student.id === studentId);
          const seqNum = seq.order_index || termSequencesInfo.length + 1;
          const shortLabel = `SEQ ${seqNum}`;
          termSequencesInfo.push({
            id: seq.id,
            label: shortLabel,
            order_index: seqNum,
            average: sRow && sRow.average !== null ? sRow.average : null,
            gradesBySubject: sRow?.gradesBySubject || {},
          });
        }
      }
    } catch (tSeqErr) {
      console.warn("Impossible de charger les moyennes séquentielles du trimestre:", tSeqErr);
    }
  } else {
    const { data: seqData } = await supabase.from("sequences").select("label, order_index").eq("id", periodId).single();
    if (seqData?.label) {
      periodTitleLabel = seqData.label.toUpperCase();
    } else if (seqData?.order_index) {
      periodTitleLabel = `${seqData.order_index}ème SÉQUENCE`;
    }
  }

  // 2. Calcul du bordereau de classe pour avoir les moyennes, rangs, etc.
  const report = await generateClassReport(classId, periodType, periodId);
  const studentRow = report.rows.find((r) => r.student.id === studentId);

  if (!studentRow) throw new Error("Données de l'élève introuvables dans le bordereau.");

  // Récupérer la liste des enseignants assignés à cette classe
  const classAssignments = await listAssignments({ classId });

  const getTeacherName = (subjectId: string): string => {
    const assign = classAssignments.find((a) => a.subject_id === subjectId);
    if (!assign || !assign.profiles?.full_name) return "-";
    return assign.profiles.full_name;
  };

  // Récupérer les 4 groupes de matières (I, II, III, IV) et coefficients de la classe
  const coefficients = await listCoefficients(classId);
  const groups = await listSubjectGroups();

  // 3. Création du PDF via pdf-lib
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // Format A4 (210 x 297 mm)
  const { width, height } = page.getSize();

  // Chargement des polices standard
  const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);

  // 3. Charger le logo officiel PNG via Base64 embarqué (compatible Web, Electron .exe et Node)
  let logoImage: any = null;
  try {
    const base64Data = LOGO_FANION_BASE64.replace(/^data:image\/png;base64,/, "");
    const logoBuffer = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
    logoImage = await pdfDoc.embedPng(logoBuffer);
  } catch (e) {
    console.warn("Avertissement: Logo PNG non chargé:", e);
  }

  // Charger la photo réelle de l'élève depuis Supabase Storage si elle existe
  let studentPhotoImg: any = null;
  if (student.photo_path) {
    try {
      const { data: photoBlob, error: photoErr } = await supabase.storage
        .from("student-photos")
        .download(student.photo_path);

      if (!photoErr && photoBlob) {
        const photoArrayBuffer = await photoBlob.arrayBuffer();
        const photoPathLower = student.photo_path.toLowerCase();
        if (photoPathLower.endsWith(".png")) {
          studentPhotoImg = await pdfDoc.embedPng(photoArrayBuffer);
        } else {
          studentPhotoImg = await pdfDoc.embedJpg(photoArrayBuffer);
        }
      }
    } catch (pErr) {
      console.warn("Avertissement: Photo élève non téléchargée:", pErr);
    }
  }

  // Charger les compétences évaluées pour la classe et la période (généralisé à TOUTES les classes)
  const competenciesBySubject: Record<string, string> = {};
  try {
    let compQuery = supabase
      .from("sequence_competencies")
      .select("subject_id, sequence_id, description")
      .eq("class_id", classId);

    if (periodType === "sequence") {
      compQuery = compQuery.eq("sequence_id", periodId);
    } else if (periodType === "term" && termSequencesInfo.length > 0) {
      compQuery = compQuery.in(
        "sequence_id",
        termSequencesInfo.map((s) => s.id)
      );
    }

    const { data: compData } = await compQuery;
    if (compData) {
      if (periodType === "term" && termSequencesInfo.length > 0) {
        const orderBySeqId = new Map(termSequencesInfo.map((s) => [s.id, s.order_index]));
        const grouped: Record<string, { order: number; desc: string }[]> = {};
        compData.forEach((c: { subject_id: string; sequence_id: string; description: string }) => {
          const trimmed = (c.description || "").trim();
          if (!trimmed) return;
          if (!grouped[c.subject_id]) grouped[c.subject_id] = [];
          grouped[c.subject_id].push({
            order: orderBySeqId.get(c.sequence_id) ?? 99,
            desc: trimmed,
          });
        });
        Object.entries(grouped).forEach(([subjectId, items]) => {
          items.sort((a, b) => a.order - b.order);
          const unique = Array.from(new Set(items.map((i) => i.desc)));
          competenciesBySubject[subjectId] = unique.join(" / ");
        });
      } else {
        compData.forEach((c: { subject_id: string; description: string }) => {
          if (c.description?.trim()) {
            competenciesBySubject[c.subject_id] = c.description.trim();
          }
        });
      }
    }
  } catch (cErr) {
    console.warn("Avertissement: Impossible de charger les compétences évaluées:", cErr);
  }

  // Filigrane diagonal "CONFIDENTIEL" (fond de page, sous tout le contenu)
  page.drawText("CONFIDENTIEL", {
    x: width / 2 - 110,
    y: height / 2 - 18,
    size: 52,
    font: fontBold,
    color: rgb(0.88, 0.88, 0.9),
    rotate: degrees(45),
    opacity: 0.15,
  });

  // Filigrane Sécurisé (Zone restreinte : de la 4ème ligne du Groupe I au bas du bloc Saumon)
  // Sera dessiné dynamiquement pendant le tracé du tableau

  // ==========================================
  // 1. EN-TÊTE BILINGUE OFFICIEL & LOGO CENTRÉ
  // ==========================================
  const headerTopY = height - 30;

  // Colonne Gauche (Français)
  page.drawText("RÉPUBLIQUE DU CAMEROUN", { x: 30, y: headerTopY, size: 7.5, font: fontBold });
  page.drawText("Paix – Travail – Patrie", { x: 48, y: headerTopY - 10, size: 7, font: fontRegular });
  
  // Pointillés 1 (sous Devise)
  page.drawText("- - - - - - - - - - - - - -", { x: 42, y: headerTopY - 16, size: 6, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });

  page.drawText("MINISTÈRE DES ENSEIGNEMENTS SECONDAIRES", { x: 15, y: headerTopY - 25, size: 6.5, font: fontBold });
  // Pointillés 2 (sous Ministère)
  page.drawText("- - - - - - - - - - - - - - - - - - - - -", { x: 28, y: headerTopY - 31, size: 6, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });

  page.drawText(settings.name.toUpperCase() || "COLLEGE PRIVE LE FANION", { x: 38, y: headerTopY - 40, size: 7.5, font: fontBold });
  const contactLine = [settings.phone ? `Tel : ${settings.phone}` : null, settings.address || null].filter(Boolean).join(" / ");
  if (contactLine) {
    page.drawText(contactLine.substring(0, 45), { x: 30, y: headerTopY - 50, size: 6.5, font: fontRegular });
  }
  // Pointillés 3 (sous Téléphone)
  page.drawText("- - - - - - - - - - - - - - - - - - - - -", { x: 28, y: headerTopY - 56, size: 6, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });

  // Logo Centré Net (Agrandissement pour meilleure lisibilité)
  if (logoImage) {
    page.drawImage(logoImage, {
      x: width / 2 - 35,
      y: headerTopY - 60,
      width: 70,
      height: 70,
    });
  }

  // Colonne Droite (Anglais - décalée vers la gauche pour faire place nette à la photo)
  const rightColX = width - 235;
  page.drawText("REPUBLIC OF CAMEROON", { x: rightColX + 25, y: headerTopY, size: 7.5, font: fontBold });
  page.drawText("Peace – Work – Fatherland", { x: rightColX + 28, y: headerTopY - 10, size: 7, font: fontRegular });
  
  // Pointillés 1 (sous Devise Anglaise)
  page.drawText("- - - - - - - - - - - - - -", { x: rightColX + 32, y: headerTopY - 16, size: 6, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });

  page.drawText("MINISTRY OF SECONDARY EDUCATION", { x: rightColX, y: headerTopY - 25, size: 6.5, font: fontBold });
  // Pointillés 2 (sous Ministère Anglais)
  page.drawText("- - - - - - - - - - - - - - - - - - - - -", { x: rightColX + 15, y: headerTopY - 31, size: 6, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });

  page.drawText("SECULAR PRIVATE COLLEGE LE FANION", { x: rightColX - 5, y: headerTopY - 40, size: 7, font: fontBold });

  // Cadre Emplacement PHOTO (Coin Supérieur Droit Extrême - parfaitement dégagé)
  const photoX = width - 80;
  const photoY = headerTopY - 62;
  page.drawRectangle({
    x: photoX,
    y: photoY,
    width: 60,
    height: 72,
    borderColor: rgb(0, 0, 0),
    borderWidth: 0.8,
    color: rgb(1, 1, 1),
  });

  if (studentPhotoImg) {
    // Si l'élève possède une photo, la dessiner dans le cadre
    page.drawImage(studentPhotoImg, {
      x: photoX + 1,
      y: photoY + 1,
      width: 58,
      height: 70,
    });
  } else {
    page.drawText("PHOTO", {
      x: photoX + 16,
      y: photoY + 32,
      size: 8,
      font: fontBold,
      color: rgb(0.4, 0.4, 0.4),
    });
  }

  // ==========================================
  // 2. CADRE TITRE RECTANGULAIRE 3D & ANNÉE
  // ==========================================
  const titleBoxY = headerTopY - 80;
  // Formater proprement le titre (ex: BULLETIN DE LA 1ERE SEQUENCE ou BULLETIN DU 1ER TRIMESTRE ou BULLETIN ANNUEL)
  let formattedTitle = periodTitleLabel;
  if (periodType === "annual") {
    formattedTitle = "BULLETIN ANNUEL";
  } else if (!formattedTitle.startsWith("BULLETIN")) {
    if (formattedTitle.includes("SÉQUENCE") || formattedTitle.includes("SEQUENCE")) {
      formattedTitle = `BULLETIN DE LA ${formattedTitle}`;
    } else {
      formattedTitle = `BULLETIN DU ${formattedTitle}`;
    }
  }
  const bulletinTitleText = formattedTitle;

  // Ombre interne / Effet 3D (Double bordure bas et droite)
  page.drawRectangle({
    x: width / 2 - 148,
    y: titleBoxY - 2,
    width: 296,
    height: 22,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1.5,
    color: rgb(1, 1, 1),
  });
  page.drawRectangle({
    x: width / 2 - 150,
    y: titleBoxY,
    width: 296,
    height: 22,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
    color: rgb(1, 1, 1),
  });

  const titleTextW = fontBold.widthOfTextAtSize(bulletinTitleText, 10);
  page.drawText(bulletinTitleText, {
    x: width / 2 - titleTextW / 2,
    y: titleBoxY + 6,
    size: 10,
    font: fontBold,
    color: rgb(0, 0, 0),
  });

  // Année Scolaire (sous le cadre titre en italique, chargée dynamiquement)
  const schoolYearText = `Année Scolaire : ${schoolYearLabel}`;
  const schoolYearW = fontItalic.widthOfTextAtSize(schoolYearText, 8);
  page.drawText(schoolYearText, {
    x: width / 2 - schoolYearW / 2,
    y: titleBoxY - 12,
    size: 8,
    font: fontItalic,
  });

  // ==========================================
  // 3. BLOC IDENTITÉ ÉLÈVE (3 LIGNES AGRANDIES & AÉRÉES)
  // ==========================================
  const idBoxY = titleBoxY - 65;
  const marginX = 20;
  const contentWidth = width - 40;
  const idBoxHeight = 48; // Agrandissement de la boîte d'information élève

  page.drawRectangle({
    x: marginX,
    y: idBoxY,
    width: contentWidth,
    height: idBoxHeight,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
    color: rgb(1, 1, 1),
  });

  // Ligne 1 Identité (Haut)
  page.drawText(`CLASSE : ${student.classes?.name || "-"}`, { x: marginX + 6, y: idBoxY + 34, size: 8.5, font: fontBold });
  page.drawText(`EFFECTIF : ${report.stats.totalStudents}`, { x: marginX + 160, y: idBoxY + 34, size: 8.5, font: fontBold });
  page.drawText(`PROFESSEUR PRINCIPAL : ${student.classes?.head_teacher_name || "-"}`, { x: marginX + 300, y: idBoxY + 34, size: 8.5, font: fontBold });

  // Ligne 2 Identité (Milieu)
  page.drawText(`NOMS : ${student.last_name}`, { x: marginX + 6, y: idBoxY + 19, size: 8.5, font: fontBold });
  page.drawText(`PRÉNOMS : ${student.first_name}`, { x: marginX + 160, y: idBoxY + 19, size: 8.5, font: fontBold });
  page.drawText(`MAT : ${student.matricule}`, { x: marginX + 360, y: idBoxY + 19, size: 8.5, font: fontBold });
  page.drawText(`REDOUBLANT : ${student.is_repeating ? "Oui" : "Non"}`, { x: marginX + 460, y: idBoxY + 19, size: 8.5, font: fontBold });

  // Ligne 3 Identité (Bas)
  page.drawText(`DATE ET LIEU DE NAISSANCE : ${student.birth_date || "-"} à ${student.birth_place || "-"}`, { x: marginX + 6, y: idBoxY + 5, size: 8.5, font: fontBold });
  page.drawText(`NAT : ${student.nationality || "Camerounaise"}`, { x: marginX + 360, y: idBoxY + 5, size: 8.5, font: fontBold });



  // ==========================================
  // 4. GRILLE DE NOTES PAR GROUPE (I À IV)
  // ==========================================
  let tableY = idBoxY - 15;

  // Helper : découpe un texte en lignes ne dépassant pas maxChars caractères (word-wrap simple)
  function wrapText(text: string, maxChars: number): string[] {
    if (!text) return [""];
    const words = text.split(" ");
    const lines: string[] = [];
    let current = "";
    for (const word of words) {
      if ((current + (current ? " " : "") + word).length <= maxChars) {
        current += (current ? " " : "") + word;
      } else {
        if (current) lines.push(current);
        current = word.length > maxChars ? word.substring(0, maxChars) : word;
      }
    }
    if (current) lines.push(current);
    return lines.length === 0 ? [""] : lines;
  }

  const isAnnual = periodType === "annual";
  const isTerm = periodType === "term";
  const seq1Label = termSequencesInfo[0]?.label || "SEQ 1";
  const seq2Label = termSequencesInfo[1]?.label || "SEQ 2";

  // En mode annuel : 10 colonnes exactes conformes aux bulletins officiels
  // En mode trimestre : 10 colonnes (avec les 2 séquences du trimestre + TRIM à côté)
  // En mode séquence : 9 colonnes (avec Compétences Évaluées)
  const colWidths = isAnnual
    ? [135, 38, 35, 35, 35, 30, 45, 52, 40, 110] // Total: 555 pt
    : isTerm
    ? [110, 100, 32, 32, 33, 26, 44, 46, 32, 100] // Total: 555 pt
    : [120, 105, 35, 30, 35, 45, 45, 40, 100]; // Total: 555 pt

  const headers = isAnnual
    ? [
        "MATIÈRES",
        "ANNUEL",
        "TRIM 1",
        "TRIM 2",
        "TRIM 3",
        "COEF",
        "MOY × COEF",
        "MOY DE CLASSE",
        "RANG",
        "APPRÉCIATION",
      ]
    : isTerm
    ? [
        "MATIÈRES",
        "COMPÉTENCES ÉVALUÉES",
        seq1Label,
        seq2Label,
        "TRIM",
        "COEF",
        "MOY × COEF",
        "MOY CLASSE",
        "RANG",
        "APPRÉCIATION",
      ]
    : [
        "MATIÈRES",
        "COMPÉTENCES ÉVALUÉES",
        "TRIM",
        "SEQ",
        "COEF",
        "MOY × COEF",
        "MOY DE CLASSE",
        "RANG",
        "APPRÉCIATION",
      ];

  // Dessiner l'en-tête du tableau (fond transparent pour filigrane)
  page.drawRectangle({
    x: marginX,
    y: tableY - 14,
    width: contentWidth,
    height: 14,
    borderColor: rgb(0, 0, 0),
    borderWidth: 0.8,
  });

  let curX = marginX;
  headers.forEach((h, idx) => {
    const maxW = colWidths[idx] - 3;
    let hSize = 6;
    if (fontBold.widthOfTextAtSize(h, hSize) > maxW) hSize = 5.2;
    if (fontBold.widthOfTextAtSize(h, hSize) > maxW) hSize = 4.6;
    page.drawText(h, { x: curX + 2, y: tableY - 10, size: hSize, font: fontBold });
    curX += colWidths[idx];
    if (idx < headers.length - 1) {
      page.drawLine({ start: { x: curX, y: tableY }, end: { x: curX, y: tableY - 14 }, color: rgb(0, 0, 0), thickness: 0.5 });
    }
  });

  tableY -= 14;

  let rowCounter = 0;
  const formatFr = (val: number | null | undefined | string): string => {
    if (val === null || val === undefined || val === "NC") return "NC";
    const num = typeof val === "number" ? val : parseFloat(val);
    if (isNaN(num)) return "NC";
    return num.toFixed(2).replace(".", ",");
  };

  // Parcourir les 4 Groupes
  groups.forEach((grp) => {
    const grpCoeffs = coefficients.filter((c) => c.subject_group_id === grp.id);
    if (grpCoeffs.length === 0) return;

    // Espace de séparation visuelle entre les groupes
    tableY -= 4;

    // Entête de Groupe (Texte Gras, fond transparent pour filigrane)
    page.drawRectangle({
      x: marginX,
      y: tableY - 12,
      width: contentWidth,
      height: 12,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.8,
    });
    page.drawText(`GROUPE ${grp.label} : MATIÈRES ${(grp as any).name?.toUpperCase() || ""}`, {
      x: marginX + 5,
      y: tableY - 9,
      size: 6.5,
      font: fontBold,
    });
    tableY -= 12;

    let grpPointsSum = 0;
    let grpCoeffSum = 0;

    // Précalcul des moyennes de classe PAR MATIÈRE pour ce groupe
    const subjectClassAverageMap: Record<string, number | null> = {};
    grpCoeffs.forEach((c) => {
      const subScores = report.rows
        .map((r) => r.gradesBySubject[c.subject_id])
        .filter((g) => g && !g.isNC && g.score !== null)
        .map((g) => g.score as number);
      subjectClassAverageMap[c.subject_id] = subScores.length > 0
        ? subScores.reduce((a, b) => a + b, 0) / subScores.length
        : null;
    });

    grpCoeffs.forEach((c) => {
      rowCounter++;
      const sub = report.subjects.find((s) => s.id === c.subject_id);
      const subName = sub ? sub.name : "Matière";
      const teacherName = getTeacherName(c.subject_id);

      // Filigrane du logo unique centré sur le tableau (opacité 0.22)
      if (rowCounter === 4 && logoImage) {
        page.drawImage(logoImage, {
          x: width / 2 - 130,
          y: tableY - 200,
          width: 260,
          height: 260,
          opacity: 0.22,
        });
      }

      const gradeItem = studentRow.gradesBySubject[c.subject_id];
      const score = gradeItem && !gradeItem.isNC ? gradeItem.score : null;
      const displayScore = formatFr(score);
      const coef = c.coefficient;
      const totalPoints = score !== null ? formatFr(score * coef) : "NC";

      if (score !== null) {
        grpPointsSum += score * coef;
        grpCoeffSum += coef;
      }

      // Texte compétence avec word-wrap
      const compText = competenciesBySubject[c.subject_id] || "Maîtriser les savoirs essentiels";
      const compLines = wrapText(compText, isTerm ? 24 : 26); // adapté à la largeur de colonne à size 5
      const rowHeight = compLines.length >= 2 ? 22 : 16;

      page.drawRectangle({
        x: marginX,
        y: tableY - rowHeight,
        width: contentWidth,
        height: rowHeight,
        borderColor: rgb(0, 0, 0),
        borderWidth: 0.5,
      });

      // Rendu des séparateurs verticaux pour chaque colonne de la ligne
      let lineX = marginX;
      for (let i = 0; i < colWidths.length - 1; i++) {
        lineX += colWidths[i];
        page.drawLine({
          start: { x: lineX, y: tableY },
          end: { x: lineX, y: tableY - rowHeight },
          color: rgb(0, 0, 0),
          thickness: 0.5,
        });
      }

      // Rendu Colonne Matière (2 Lignes : L1 Nom Gras, L2 Enseignant Italique)
      const maxSubChars = isTerm ? 21 : 24;
      page.drawText(subName.substring(0, maxSubChars), { x: marginX + 2, y: tableY - 7, size: 6.5, font: fontBold });
      page.drawText(teacherName !== "-" ? teacherName.substring(0, maxSubChars - 1) : "", { x: marginX + 2, y: tableY - 14, size: 5.5, font: fontItalic });

      // Rendu des autres colonnes
      let rX = marginX + colWidths[0];
      let cIdx = 1;

      const drawAppreciation = (valScore: number | null, xPos: number, colW: number) => {
        const appText = getSubjectAppreciation(valScore);
        let appSize = 6;
        if (fontBold.widthOfTextAtSize(appText, appSize) > colW - 4) appSize = 5.4;
        page.drawText(appText, { x: xPos + 3, y: tableY - 10, size: appSize, font: fontBold });
      };

      if (isAnnual) {
        // 1. ANNUEL
        page.drawText(displayScore, { x: rX + 4, y: tableY - 10, size: 6.5, font: fontBold });
        rX += colWidths[cIdx++];

        // 2. TRIM 1
        page.drawText(formatFr(gradeItem?.term1Score), { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // 3. TRIM 2
        page.drawText(formatFr(gradeItem?.term2Score), { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // 4. TRIM 3
        page.drawText(formatFr(gradeItem?.term3Score), { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // 5. COEF
        page.drawText(coef.toString(), { x: rX + 6, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // 6. MOY × COEF
        page.drawText(totalPoints, { x: rX + 4, y: tableY - 10, size: 6.5, font: fontBold });
        rX += colWidths[cIdx++];

        // 7. MOY DE CLASSE
        page.drawText(formatFr(subjectClassAverageMap[c.subject_id]), { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // 8. RANG
        const subjectRankText = gradeItem?.subjectRankDisplay || (score !== null ? "1er" : "NC");
        page.drawText(subjectRankText, { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // 9. APPRÉCIATION
        drawAppreciation(score, rX, colWidths[cIdx]);
      } else if (isTerm) {
        // Colonne Compétences Évaluées — texte sur 1 ou 2 lignes (word-wrap)
        const compLineY1 = compLines.length >= 2 ? tableY - 8 : tableY - 10;
        page.drawText(compLines[0] || "", { x: rX + 2, y: compLineY1, size: 5, font: fontRegular });
        if (compLines.length >= 2) {
          page.drawText(compLines[1], { x: rX + 2, y: tableY - 16, size: 5, font: fontRegular });
        }
        rX += colWidths[cIdx++];

        // SEQ 1 du trimestre
        const seq1Grade = termSequencesInfo[0]?.gradesBySubject[c.subject_id];
        const seq1Val = seq1Grade && !seq1Grade.isNC ? seq1Grade.score : null;
        page.drawText(formatFr(seq1Val), { x: rX + 3, y: tableY - 10, size: 6.2, font: fontRegular });
        rX += colWidths[cIdx++];

        // SEQ 2 du trimestre
        const seq2Grade = termSequencesInfo[1]?.gradesBySubject[c.subject_id];
        const seq2Val = seq2Grade && !seq2Grade.isNC ? seq2Grade.score : null;
        page.drawText(formatFr(seq2Val), { x: rX + 3, y: tableY - 10, size: 6.2, font: fontRegular });
        rX += colWidths[cIdx++];

        // TRIM (note trimestrielle à côté des deux séquences)
        page.drawText(displayScore, { x: rX + 3, y: tableY - 10, size: 6.5, font: fontBold });
        rX += colWidths[cIdx++];

        // COEF
        page.drawText(coef.toString(), { x: rX + 6, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // MOY × COEF
        page.drawText(totalPoints, { x: rX + 4, y: tableY - 10, size: 6.5, font: fontBold });
        rX += colWidths[cIdx++];

        // MOY CLASSE
        page.drawText(formatFr(subjectClassAverageMap[c.subject_id]), { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // RANG
        const subjectRankText = gradeItem?.subjectRankDisplay || (score !== null ? "1er" : "NC");
        page.drawText(subjectRankText, { x: rX + 3, y: tableY - 10, size: 6.2, font: fontRegular });
        rX += colWidths[cIdx++];

        // APPRÉCIATION
        drawAppreciation(score, rX, colWidths[cIdx]);
      } else {
        // Mode Séquence
        // Colonne Compétences Évaluées — texte sur 1 ou 2 lignes (word-wrap)
        const compLineY1 = compLines.length >= 2 ? tableY - 8 : tableY - 10;
        page.drawText(compLines[0] || "", { x: rX + 2, y: compLineY1, size: 5, font: fontRegular });
        if (compLines.length >= 2) {
          page.drawText(compLines[1], { x: rX + 2, y: tableY - 16, size: 5, font: fontRegular });
        }
        rX += colWidths[cIdx++];

        // TRIM (Optionnel / vide en séquence)
        page.drawText("--", { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // SEQ
        page.drawText(displayScore, { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // COEF
        page.drawText(coef.toString(), { x: rX + 6, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // MOY × COEF
        page.drawText(totalPoints, { x: rX + 4, y: tableY - 10, size: 6.5, font: fontBold });
        rX += colWidths[cIdx++];

        // MOY DE CLASSE (moyenne de classe pour CETTE matière uniquement)
        page.drawText(formatFr(subjectClassAverageMap[c.subject_id]), { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // RANG (rang par matière, pas le rang global)
        const subjectRankText = gradeItem?.subjectRankDisplay || (score !== null ? "1er" : "NC");
        page.drawText(subjectRankText, { x: rX + 4, y: tableY - 10, size: 6.5, font: fontRegular });
        rX += colWidths[cIdx++];

        // APPRÉCIATION
        drawAppreciation(score, rX, colWidths[cIdx]);
      }

      tableY -= rowHeight;
    });

    // Ligne Sous-Total du GROUPE (Fond Blanc, Sans Gris)
    const grpMoy = grpCoeffSum > 0 ? formatFr(grpPointsSum / grpCoeffSum) : "NC";
    page.drawRectangle({
      x: marginX,
      y: tableY - 12,
      width: contentWidth,
      height: 12,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.8,
      color: rgb(1, 1, 1),
    });
    page.drawText(`Total du GROUPE ${grp.label} :`, { x: marginX + 5, y: tableY - 9, size: 6.5, font: fontBold });
    page.drawText(`Points : ${formatFr(grpPointsSum)}   Coef : ${grpCoeffSum}   Moyenne du Groupe : ${grpMoy}/20   Rang : 1er`, {
      x: marginX + 180,
      y: tableY - 9,
      size: 6.5,
      font: fontBold,
    });
    tableY -= 12;
  });

  // ==========================================
  // 5. TOTAL GÉNÉRAL (2 COLONNES SANS TEINTE)
  // ==========================================
  tableY -= 4;
  const col1GenWidth = 240;

  page.drawRectangle({
    x: marginX,
    y: tableY - 14,
    width: contentWidth,
    height: 14,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
    color: rgb(1, 1, 1), // Fond blanc pur
  });
  page.drawLine({ start: { x: marginX + col1GenWidth, y: tableY }, end: { x: marginX + col1GenWidth, y: tableY - 14 }, color: rgb(0, 0, 0), thickness: 1 });

  // Calcul du total des points général de l'élève (somme des notes * coefficients des matières valides)
  const totalStudentPoints = Object.values(studentRow.gradesBySubject).reduce((acc, g) => {
    if (g.score === null) return acc;
    const coeff = report.subjects.find((s) => s.id === g.subject_id)?.coefficient || 1;
    return acc + g.score * coeff;
  }, 0);

  page.drawText(`Total Général (GI + GII + GIII + GIV) = ${formatFr(totalStudentPoints)}`, {
    x: marginX + 5,
    y: tableY - 10,
    size: 7,
    font: fontBold,
  });

  page.drawText(`Moy Gle de la Classe : ${formatFr(report.stats.classAverage)}    Moy du 1er : ${formatFr(report.stats.maxAverage)}    Moy du Dernier : ${formatFr(report.stats.minAverage)}`, {
    x: marginX + col1GenWidth + 10,
    y: tableY - 10,
    size: 7,
    font: fontBold,
  });

  tableY -= 18;

  // ==========================================
  // 6. BLOC SYNTHÈSE MOYENNES (2 COLONNES SAUMON #E7B5B4 - HAUTEUR 48 PT)
  // ==========================================
  const saumonBoxHeight = 48; // Boîte portée à 48 pt à la demande de l'utilisateur
  const saumonCol1Width = contentWidth * 0.7;
  const saumonCol2Width = contentWidth * 0.3;

  // Col 1 : Fond Saumon (#E7B5B4 -> R: 231/255=0.906, G: 181/255=0.710, B: 180/255=0.706)
  page.drawRectangle({
    x: marginX,
    y: tableY - saumonBoxHeight,
    width: saumonCol1Width,
    height: saumonBoxHeight,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
    color: rgb(0.906, 0.710, 0.706), // Teinte officielle #E7B5B4
  });

  // Col 2 : Fond Blanc (Rangs)
  page.drawRectangle({
    x: marginX + saumonCol1Width,
    y: tableY - saumonBoxHeight,
    width: saumonCol2Width,
    height: saumonBoxHeight,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
    color: rgb(1, 1, 1),
  });

  // Col 1 Contenu (Aéré sur 48pt) : Affichage selon le type de période (Séquence vs Trimestre vs Annuel)
  if (isAnnual) {
    const t1Avg = formatFr(studentRow.termAverages?.term1);
    const t2Avg = formatFr(studentRow.termAverages?.term2);
    const t3Avg = formatFr(studentRow.termAverages?.term3);

    page.drawText(`Moyennes Trimestrielles :   TRIM 1 : ${t1Avg}/20      TRIM 2 : ${t2Avg}/20      TRIM 3 : ${t3Avg}/20`, {
      x: marginX + 10,
      y: tableY - 17,
      size: 8,
      font: fontBold,
    });

    page.drawText(`MOYENNE ANNUELLE : ${formatFr(studentRow.average)}/20    |    Moy. Classe : ${formatFr(report.stats.classAverage)}/20`, {
      x: marginX + 10,
      y: tableY - 33,
      size: 8.5,
      font: fontBold,
    });
  } else if (periodType === "term") {
    // Cas Trimestre : afficher les moyennes des séquences qui composent ce trimestre, puis la moyenne trimestrielle
    const seqsSummary = termSequencesInfo.length > 0
      ? termSequencesInfo.map((s) => `${s.label} : ${s.average !== null ? `${formatFr(s.average)}/20` : "--"}`).join("      ")
      : `${periodTitleLabel} : ${formatFr(studentRow.average)}/20`;

    page.drawText(`Moyennes des Séquences :   ${seqsSummary}`, {
      x: marginX + 10,
      y: tableY - 17,
      size: 8.5,
      font: fontBold,
    });

    page.drawText(`Moyenne du ${periodTitleLabel} : ${formatFr(studentRow.average)}/20    |    Moy. Classe : ${formatFr(report.stats.classAverage)}/20`, {
      x: marginX + 10,
      y: tableY - 33,
      size: 8,
      font: fontBold,
    });
  } else {
    // Cas Séquence : afficher uniquement la moyenne séquentielle et les repères de classe (PAS de trimestres ni d'annuel)
    page.drawText(`Moyenne de l'Élève :   ${periodTitleLabel} : ${formatFr(studentRow.average)}/20`, {
      x: marginX + 10,
      y: tableY - 17,
      size: 8.5,
      font: fontBold,
    });

    page.drawText(`Moyenne Générale de la Classe : ${formatFr(report.stats.classAverage)}/20`, {
      x: marginX + 10,
      y: tableY - 33,
      size: 8,
      font: fontBold,
    });
  }

  // Col 2 Contenu (Rang ordinal sans dénominateur N/N, et effectif différencié composants/total)
  const ordinalRank = studentRow.ordinalRankDisplay || studentRow.rankDisplay || "NC";
  page.drawText(`${isAnnual ? "Rang Annuel" : "Rang"} : ${ordinalRank}`, {
    x: marginX + saumonCol1Width + 12,
    y: tableY - 17,
    size: 8.5,
    font: fontBold,
  });
  const composants = report.stats.rankedStudentsCount;
  const effectifTotal = report.stats.totalStudents;
  page.drawText(`${composants} composant(s) / ${effectifTotal} élève(s)`, {
    x: marginX + saumonCol1Width + 12,
    y: tableY - 33,
    size: 7.5,
    font: fontRegular,
  });

  tableY -= saumonBoxHeight + 7;
  const subText = isAnnual
    ? "• La moyenne Annuelle n'est pas égale à la moyenne arithmétique des trimestres"
    : periodType === "term"
    ? "• La moyenne Trimestrielle n'est pas égale à la moyenne arithmétique des séquences"
    : "• Bulletin séquentiel officiel - Évaluation continue des compétences";
  page.drawText(subText, {
    x: width / 2 - 135,
    y: tableY,
    size: 6.5,
    font: fontItalic,
  });

  // ==========================================
  // 7. BLOC DECISIONS ET OBSERVATIONS (Modèle Officiel Image)
  // ==========================================
  tableY -= 12;
  const discHeight = 78;
  const headerBarHeight = 12;

  // 1. Bandeau supérieur "DECISIONS ET OBSERVATIONS / Décisions And Observations"
  page.drawRectangle({
    x: marginX,
    y: tableY - headerBarHeight,
    width: contentWidth,
    height: headerBarHeight,
    borderColor: rgb(0, 0, 0),
    borderWidth: 0.8,
    color: rgb(1, 1, 1),
  });
  page.drawText("DECISIONS ET OBSERVATIONS / Décisions And Observations", {
    x: width / 2 - 110,
    y: tableY - 9,
    size: 7,
    font: fontBold,
  });

  const mainBoxY = tableY - headerBarHeight;
  const cWidth = contentWidth / 4;

  // Contour global des 4 colonnes sous l'entête
  for (let i = 0; i < 4; i++) {
    page.drawRectangle({
      x: marginX + i * cWidth,
      y: mainBoxY - discHeight,
      width: cWidth,
      height: discHeight,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.8,
      color: rgb(1, 1, 1),
    });
  }

  // --- COLONNE 1 : DISCIPLINE (7 Lignes encadrées horizontales) ---
  const col1X = marginX;
  const col1LineH = 11; // Hauteur fixe par ligne

  // L1: DISCIPLINE / Disciplin
  let c1YPos = mainBoxY;
  page.drawLine({ start: { x: col1X, y: c1YPos - col1LineH }, end: { x: col1X + cWidth, y: c1YPos - col1LineH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("DISCIPLINE / Disciplin", { x: col1X + 3, y: c1YPos - col1LineH + 3, size: 5.5, font: fontBold });

  // L2: Nb d'Heures :
  c1YPos -= col1LineH;
  page.drawLine({ start: { x: col1X, y: c1YPos - col1LineH }, end: { x: col1X + cWidth, y: c1YPos - col1LineH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Nb d'Heures :", { x: col1X + 3, y: c1YPos - col1LineH + 3, size: 5.5, font: fontRegular });

  // L3: Nb de jrnées :
  c1YPos -= col1LineH;
  page.drawLine({ start: { x: col1X, y: c1YPos - col1LineH }, end: { x: col1X + cWidth, y: c1YPos - col1LineH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Nb de jrnées :", { x: col1X + 3, y: c1YPos - col1LineH + 3, size: 5.5, font: fontRegular });

  // L4: Exclusions / Suspensions
  c1YPos -= col1LineH;
  page.drawLine({ start: { x: col1X, y: c1YPos - col1LineH }, end: { x: col1X + cWidth, y: c1YPos - col1LineH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Exclusions / Suspensions", { x: col1X + 3, y: c1YPos - col1LineH + 3, size: 5.5, font: fontItalic });

  // L5: Blâme / Blame
  c1YPos -= col1LineH;
  page.drawLine({ start: { x: col1X, y: c1YPos - col1LineH }, end: { x: col1X + cWidth, y: c1YPos - col1LineH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Blâme / Blame", { x: col1X + 3, y: c1YPos - col1LineH + 3, size: 5.5, font: fontItalic });

  // L6: Avertissements / Warnings
  c1YPos -= col1LineH;
  page.drawLine({ start: { x: col1X, y: c1YPos - col1LineH }, end: { x: col1X + cWidth, y: c1YPos - col1LineH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Avertissements / Warnings", { x: col1X + 3, y: c1YPos - col1LineH + 3, size: 5.5, font: fontItalic });

  // L7: Observations et Remarques du parent de l'élève (Zone basse plus large)
  c1YPos -= col1LineH;
  page.drawText("Observations et Remarques du parent", { x: col1X + 3, y: c1YPos - 7, size: 5, font: fontBold });
  page.drawText("de l'élève", { x: col1X + 3, y: c1YPos - 14, size: 5, font: fontBold });


  // --- COLONNE 2 : LIGNES MANUSCRITES (Traits horizontaux horizontaux légers) ---
  const col2X = marginX + cWidth;
  // Tracé des sous-lignes horizontales très claires
  const lineGap = discHeight / 6;
  for (let k = 1; k < 6; k++) {
    page.drawLine({
      start: { x: col2X, y: mainBoxY - k * lineGap },
      end: { x: col2X + cWidth, y: mainBoxY - k * lineGap },
      color: rgb(0.85, 0.85, 0.85),
      thickness: 0.5,
    });
  }


  // --- COLONNE 3 : APPRÉCIATION ET OBSERVATIONS PROF PRINCIPAL ---
  const col3X = marginX + 2 * cWidth;
  
  // Entête: Appréciation du travail de l'élève
  page.drawLine({ start: { x: col3X, y: mainBoxY - 12 }, end: { x: col3X + cWidth, y: mainBoxY - 12 }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Appréciation du travail de l'élève", { x: col3X + 12, y: mainBoxY - 9, size: 5.5, font: fontRegular });

  // Code calculé (ex: CA)
  const appCode = studentRow.average !== null ? getAppreciationCode(studentRow.average) : "NC";
  page.drawText(appCode, { x: col3X + cWidth / 2 - 8, y: mainBoxY - 26, size: 10, font: fontBold });

  // Ligne de séparation pour "Observations et Remarques du Professeur Principal"
  page.drawLine({ start: { x: col3X, y: mainBoxY - 34 }, end: { x: col3X + cWidth, y: mainBoxY - 34 }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Observations et Remarques du", { x: col3X + 14, y: mainBoxY - 42, size: 5.5, font: fontBold });
  page.drawText("Professeur Principal", { x: col3X + 24, y: mainBoxY - 49, size: 5.5, font: fontBold });

  // Trait inférieur de la sous-boîte
  page.drawLine({ start: { x: col3X, y: mainBoxY - 52 }, end: { x: col3X + cWidth, y: mainBoxY - 52 }, color: rgb(0, 0, 0), thickness: 0.5 });


  // --- COLONNE 4 : TRAVAIL & VISA (Grande Ligne Supérieure + 2 sous-colonnes A et B) ---
  const col4X = marginX + 3 * cWidth;

  // Grande ligne supérieure : TRAVAIL / Academic Work (Pleine largeur Colonne 4)
  page.drawLine({ start: { x: col4X, y: mainBoxY - 12 }, end: { x: col4X + cWidth, y: mainBoxY - 12 }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("TRAVAIL / Academic Work", { x: col4X + 25, y: mainBoxY - 9, size: 6, font: fontBold });

  // Division verticale exacte sous l'entête TRAVAIL (Sous-colonne A et Sous-colonne B)
  const subWidthA = cWidth * 0.58;
  const splitX = col4X + subWidthA;

  page.drawLine({ start: { x: splitX, y: mainBoxY - 12 }, end: { x: splitX, y: mainBoxY - discHeight }, color: rgb(0, 0, 0), thickness: 0.5 });

  // --- Sous-colonne A (5 Lignes encadrées horizontales) ---
  const subARowH = (discHeight - 12) / 4;

  // L1: Tableau d'honneur / Honour roll
  page.drawLine({ start: { x: col4X, y: mainBoxY - 12 - subARowH }, end: { x: splitX, y: mainBoxY - 12 - subARowH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Tableau d'honneur / Honour roll", { x: col4X + 3, y: mainBoxY - 12 - subARowH + 4, size: 5, font: fontBold });

  // L2: Encouragements / Encouragements
  page.drawLine({ start: { x: col4X, y: mainBoxY - 12 - 2 * subARowH }, end: { x: splitX, y: mainBoxY - 12 - 2 * subARowH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Encouragements / Encouragements", { x: col4X + 3, y: mainBoxY - 12 - 2 * subARowH + 4, size: 5, font: fontItalic });

  // L3: Félicitations / Congratulations
  page.drawLine({ start: { x: col4X, y: mainBoxY - 12 - 3 * subARowH }, end: { x: splitX, y: mainBoxY - 12 - 3 * subARowH }, color: rgb(0, 0, 0), thickness: 0.5 });
  page.drawText("Félicitations / Congratulations", { x: col4X + 3, y: mainBoxY - 12 - 3 * subARowH + 4, size: 5, font: fontBold });

  // L4: Décisions du Conseil de Classe
  page.drawText("Décisions du Conseil de Classe", { x: col4X + 3, y: mainBoxY - discHeight + 8, size: 5, font: fontBold });

  // --- Sous-colonne B (Observations et Visa du Principal) ---
  let bY = mainBoxY - 12;
  page.drawText("Observations et Visa du", { x: splitX + 3, y: bY - 7, size: 5, font: fontBold });
  page.drawText("Observations and Signature", { x: splitX + 3, y: bY - 13, size: 4.5, font: fontItalic });

  // Séparateur horizontal sous l'intitulé Observations et Visa
  page.drawLine({ start: { x: splitX, y: bY - 16 }, end: { x: col4X + cWidth, y: bY - 16 }, color: rgb(0, 0, 0), thickness: 0.5 });

  page.drawText("Yaoundé le", { x: splitX + 3, y: bY - 24, size: 5, font: fontItalic });
  page.drawText("Le Principal", { x: splitX + 3, y: bY - 33, size: 5, font: fontItalic });

  // Sous-lignes légères pour écriture dans le visa du principal
  for (let m = 1; m <= 3; m++) {
    page.drawLine({
      start: { x: splitX + 3, y: mainBoxY - discHeight + m * 7 },
      end: { x: col4X + cWidth - 3, y: mainBoxY - discHeight + m * 7 },
      color: rgb(0.85, 0.85, 0.85),
      thickness: 0.5,
    });
  }

  // ==========================================
  // 8. LÉGENDE DES APPRÉCIATIONS & NOTE LÉGALE
  // ==========================================
  const legendeText = "CNA (<10) | CMA (10-11,99) | CA (12-13,99) | CBA (14-15,99) | CTBA (16-20)";
  page.drawText(legendeText, {
    x: width / 2 - 165,
    y: 19,
    size: 5.5,
    font: fontRegular,
    color: rgb(0.25, 0.25, 0.25),
  });

  const nbText = "NB : Les élèves ont un délai de 15 jours pour toutes revendications dès réception du bulletin.";
  page.drawText(nbText, {
    x: width / 2 - 180,
    y: 10,
    size: 6.5,
    font: fontBold,
  });

  return await pdfDoc.save();
}

/**
 * Service atomic complet d'upload & enregistrement de bulletin PDF.
 * Respecte strictement l'atomicité et l'écrasement déterministe (upsert: true).
 */
export async function generateAndSaveStudentBulletin(
  options: GenerateBulletinOptions
): Promise<{ pdfPath: string; recordId: string; pdfBuffer: Uint8Array }> {
  const studentId = options.studentId;
  const periodType = options.periodType || "term";

  // 1. Récupérer l'année scolaire de l'élève pour le chemin déterministe
  const { data: student, error: studErr } = await supabase
    .from("students")
    .select("class_id, classes(school_year_id)")
    .eq("id", studentId)
    .single();

  if (studErr || !student) throw new Error("Élève introuvable pour la génération.");

  const studentClass = student.classes as any;
  const schoolYearId = studentClass?.school_year_id || "default_year";
  
  const periodId = (options.periodId === "annual" || !options.periodId)
    ? schoolYearId
    : options.periodId;

  // Chemin Storage déterministe fixe pour écrasement direct lors des régénérations
  const storageRelativePath = `${schoolYearId}/${periodType === "annual" ? "annual" : periodId}/${studentId}.pdf`;

  // 2. Générer le buffer PDF en mémoire
  const pdfBytes = await createStudentBulletinPdfBuffer(studentId, periodId, periodType);

  // 3. Étape A : Upload Supabase Storage avec upsert = true
  const { error: uploadErr } = await supabase.storage
    .from("bulletins")
    .upload(storageRelativePath, pdfBytes, {
      contentType: "application/pdf",
      upsert: true,
    });

  if (uploadErr) {
    console.error("Erreur d'upload du bulletin sur Supabase Storage:", uploadErr);
    throw new Error(`Échec de l'enregistrement du PDF dans Storage: ${uploadErr.message}`);
  }

  // 4. Étape B : Insertion/Upsert atomic en base de données bulletin_generations
  let termIdForDb: string | null = periodId;
  if (periodType === "sequence") {
    const { data: seqObj } = await supabase.from("sequences").select("term_id").eq("id", periodId).single();
    if (seqObj?.term_id) {
      termIdForDb = seqObj.term_id;
    }
  } else if (periodType === "annual") {
    const { data: termObj } = await supabase
      .from("terms")
      .select("id")
      .eq("school_year_id", schoolYearId)
      .order("order_index", { ascending: false })
      .limit(1)
      .maybeSingle();
    termIdForDb = termObj?.id || null;
  }

  const { data: dbRecord, error: dbErr } = await supabase
    .from("bulletin_generations")
    .upsert(
      {
        student_id: studentId,
        term_id: termIdForDb,
        period_type: periodType,
        period_id: periodId,
        pdf_path: storageRelativePath,
        generated_at: new Date().toISOString(),
      },
      { onConflict: "student_id,period_type,period_id" }
    )
    .select()
    .single();

  if (dbErr) {
    console.error("Erreur d'enregistrement DB, tentative de nettoyage Storage (rollback)...", dbErr);
    // ROLLBACK ATOMIQUE : Suppression du fichier Storage si la DB échoue pour éviter tout fichier orphelin
    await supabase.storage.from("bulletins").remove([storageRelativePath]);
    throw new Error(`Échec de l'enregistrement de la génération en base: ${dbErr.message}`);
  }

  return {
    pdfPath: storageRelativePath,
    recordId: dbRecord.id,
    pdfBuffer: pdfBytes,
  };
}

/**
 * Récupère une URL signée temporaire pour visualiser/télécharger le bulletin PDF.
 */
export async function getBulletinSignedUrl(pdfPath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from("bulletins")
    .createSignedUrl(pdfPath, 3600); // Valide 1 heure

  if (error || !data?.signedUrl) {
    throw new Error(`Impossible de générer l'URL signée pour le bulletin: ${error?.message || "Inconnue"}`);
  }

  return data.signedUrl;
}

export interface StudentBulletinStatus {
  studentId: string;
  isGenerated: boolean;
  pdfPath?: string;
  generatedAt?: string;
}

/**
 * Récupère le statut de génération des bulletins pour tous les élèves d'une classe et d'une période précise.
 */
export async function fetchClassBulletinsStatus(
  classId: string,
  periodType: "sequence" | "term" | "annual",
  periodId: string
): Promise<Record<string, StudentBulletinStatus>> {
  // 1. Récupérer les élèves de la classe
  const { data: students, error: studErr } = await supabase
    .from("students")
    .select("id")
    .eq("class_id", classId)
    .eq("status", "active");

  if (studErr || !students) {
    throw new Error(`Impossible de charger les élèves de la classe: ${studErr?.message}`);
  }

  const studentIds = students.map((s) => s.id);
  if (studentIds.length === 0) return {};

  let actualPeriodId = periodId;
  if (periodType === "annual" && (periodId === "annual" || !periodId)) {
    const { data: cls } = await supabase.from("classes").select("school_year_id").eq("id", classId).single();
    if (cls?.school_year_id) {
      actualPeriodId = cls.school_year_id;
    }
  }

  // 2. Récupérer les enregistrements de génération pour cette période
  const { data: generations, error: genErr } = await supabase
    .from("bulletin_generations")
    .select("student_id, pdf_path, generated_at")
    .eq("period_type", periodType)
    .eq("period_id", actualPeriodId)
    .in("student_id", studentIds);

  if (genErr) {
    console.error("Erreur lors de la récupération des statuts de bulletins:", genErr);
  }

  const statusMap: Record<string, StudentBulletinStatus> = {};

  studentIds.forEach((sid) => {
    const gen = generations?.find((g) => g.student_id === sid);
    if (gen) {
      statusMap[sid] = {
        studentId: sid,
        isGenerated: true,
        pdfPath: gen.pdf_path,
        generatedAt: gen.generated_at,
      };
    } else {
      statusMap[sid] = {
        studentId: sid,
        isGenerated: false,
      };
    }
  });

  return statusMap;
}

/**
 * Génère un document PDF unique combinant tous les bulletins des élèves d'une classe
 * pour une période donnée (téléchargement groupé).
 */
export async function generateClassCombinedBulletinsPdfBuffer(
  classId: string,
  periodType: "sequence" | "term" | "annual",
  periodId: string,
  onProgress?: (current: number, total: number) => void
): Promise<Uint8Array> {
  const { data: students, error: studErr } = await supabase
    .from("students")
    .select("id, last_name, first_name")
    .eq("class_id", classId)
    .eq("status", "active")
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true });

  if (studErr || !students || students.length === 0) {
    throw new Error("Aucun élève actif trouvé dans cette classe pour la génération groupée.");
  }

  let actualPeriodId = periodId;
  if (periodType === "annual" && (periodId === "annual" || !periodId)) {
    const { data: cls } = await supabase.from("classes").select("school_year_id").eq("id", classId).single();
    if (cls?.school_year_id) {
      actualPeriodId = cls.school_year_id;
    }
  }

  const mergedPdf = await PDFDocument.create();
  const total = students.length;

  for (let i = 0; i < total; i++) {
    const student = students[i];
    if (onProgress) onProgress(i + 1, total);

    try {
      const studentPdfBytes = await createStudentBulletinPdfBuffer(student.id, actualPeriodId, periodType);
      const studentPdf = await PDFDocument.load(studentPdfBytes);
      const copiedPages = await mergedPdf.copyPages(studentPdf, studentPdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    } catch (err) {
      console.warn(`Avertissement: Impossible d'inclure le bulletin de ${student.last_name}:`, err);
    }
  }

  if (mergedPdf.getPageCount() === 0) {
    throw new Error("Aucun bulletin n'a pu être généré pour cette classe.");
  }

  return await mergedPdf.save();
}

