import { PDFDocument, rgb, StandardFonts, degrees } from "pdf-lib";
import { GlobalExamStatsData } from "../services/globalExamStatsService";
import { getSchoolSettings, SchoolSettings } from "../services/settingsService";
import { LOGO_FANION_BASE64 } from "../assets/logoBase64";
import { LOGO_PRIMAIRE_BASE64 } from "../assets/logoPrimaireBase64";

export interface GenerateGlobalStatsPdfOptions {
  statsData: GlobalExamStatsData;
  periodLabel: string;
  divisionLabel?: string;
}

function drawWatermark(page: any, fontBold: any, width: number, height: number) {
  page.drawText("CONFIDENTIEL", {
    x: width / 2 - 130,
    y: height / 2 - 18,
    size: 52,
    font: fontBold,
    color: rgb(0.88, 0.88, 0.9),
    rotate: degrees(45),
    opacity: 0.16,
  });
}

export async function generateGlobalExamStatsPdf(
  options: GenerateGlobalStatsPdfOptions
): Promise<Uint8Array> {
  const { statsData, periodLabel, divisionLabel = "Toutes divisions" } = options;
  const settings: SchoolSettings = await getSchoolSettings();

  // Format A4 Portrait standard : 595.28 x 841.89 pt
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const inkColor = rgb(0.082, 0.039, 0.368); // #150A5E
  const slateColor = rgb(0.356, 0.419, 0.51); // #5B6B82
  const lineColor = rgb(0.82, 0.84, 0.88);
  const headerBgColor = rgb(0.95, 0.95, 0.98);
  const zebraBgColor = rgb(0.985, 0.988, 0.995);
  const whiteColor = rgb(1, 1, 1);
  const emeraldColor = rgb(0.06, 0.5, 0.25);
  const roseColor = rgb(0.75, 0.15, 0.15);

  let logoImage: any = null;
  try {
    const isPrimary = statsData.divisionFilter === "primaire";
    const base64Data = (isPrimary ? LOGO_PRIMAIRE_BASE64 : LOGO_FANION_BASE64).replace(/^data:image\/[a-z]+;base64,/, "");
    const logoBuffer = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
    logoImage = isPrimary ? await pdfDoc.embedJpg(logoBuffer) : await pdfDoc.embedPng(logoBuffer);
  } catch (e) {
    console.warn("Logo non chargé sur synthèse globale:", e);
  }

  // --- PAGE 1 : Indicateurs Globaux, Palmarès Top 5 & Flop 5, Courbe de distribution ---
  const page1 = pdfDoc.addPage([595.28, 841.89]);
  const { width, height } = page1.getSize();
  drawWatermark(page1, fontBold, width, height);

  const startX = 35;
  const contentWidth = width - 70; // 525.28 pt
  let curY = height - 22;

  // 1. En-tête bilingue Cameroun
  page1.drawText("REPUBLIQUE DU CAMEROUN", { x: startX, y: curY, size: 7, font: fontBold, color: inkColor });
  page1.drawText("Paix - Travail - Patrie", { x: startX, y: curY - 9, size: 6, font: fontRegular, color: slateColor });
  page1.drawText("DELEGATION REGIONALE DU CENTRE", { x: startX, y: curY - 17, size: 5.5, font: fontRegular, color: inkColor });

  const rightX = width - startX - 160;
  page1.drawText("REPUBLIC OF CAMEROON", { x: rightX, y: curY, size: 7, font: fontBold, color: inkColor });
  page1.drawText("Peace - Work - Fatherland", { x: rightX, y: curY - 9, size: 6, font: fontRegular, color: slateColor });
  page1.drawText("REGIONAL DELEGATION FOR CENTRE", { x: rightX, y: curY - 17, size: 5.5, font: fontRegular, color: inkColor });

  // Logo au centre
  if (logoImage) {
    page1.drawImage(logoImage, {
      x: width / 2 - 20,
      y: curY - 26,
      width: 40,
      height: 40,
    });
  }

  curY -= 48;

  // Titre du document
  page1.drawRectangle({
    x: startX,
    y: curY - 32,
    width: contentWidth,
    height: 32,
    color: headerBgColor,
    borderColor: inkColor,
    borderWidth: 1,
  });

  const title = "BILAN STATISTIQUE GLOBAL DES ÉVALUATIONS";
  const titleW = fontBold.widthOfTextAtSize(title, 10);
  page1.drawText(title, {
    x: startX + (contentWidth - titleW) / 2,
    y: curY - 14,
    size: 10,
    font: fontBold,
    color: inkColor,
  });

  const sub = `PÉRIODE : ${periodLabel.toUpperCase()}   •   EFFECTIF TOTAL : ${statsData.stats.totalStudents} ÉLÈVES (${statsData.stats.totalGirls} FILLES / ${statsData.stats.totalBoys} GARÇONS)`;
  const subW = fontBold.widthOfTextAtSize(sub, 7);
  page1.drawText(sub, {
    x: startX + (contentWidth - subW) / 2,
    y: curY - 26,
    size: 7,
    font: fontBold,
    color: slateColor,
  });

  curY -= 42;

  // 2. Grille des 4 Métriques Globales (KPI Cards)
  const cardW = (contentWidth - 18) / 4;
  const cardH = 46;

  // Carte 1 : Effectif
  page1.drawRectangle({ x: startX, y: curY - cardH, width: cardW, height: cardH, color: whiteColor, borderColor: lineColor, borderWidth: 0.8 });
  page1.drawText("EFFECTIF GLOBAL", { x: startX + 6, y: curY - 10, size: 6, font: fontBold, color: slateColor });
  page1.drawText(`${statsData.stats.totalStudents}`, { x: startX + 6, y: curY - 24, size: 12, font: fontBold, color: inkColor });
  page1.drawText(`F: ${statsData.stats.totalGirls} (${statsData.stats.girlsPercent.toFixed(0)}%) | G: ${statsData.stats.totalBoys} (${statsData.stats.boysPercent.toFixed(0)}%)`, {
    x: startX + 6, y: curY - 38, size: 5.5, font: fontBold, color: slateColor
  });

  // Carte 2 : Ayant Composé
  const c2X = startX + cardW + 6;
  page1.drawRectangle({ x: c2X, y: curY - cardH, width: cardW, height: cardH, color: whiteColor, borderColor: lineColor, borderWidth: 0.8 });
  page1.drawText("AYANT COMPOSÉ", { x: c2X + 6, y: curY - 10, size: 6, font: fontBold, color: slateColor });
  page1.drawText(`${statsData.stats.totalRanked} / ${statsData.stats.totalStudents}`, { x: c2X + 6, y: curY - 24, size: 12, font: fontBold, color: inkColor });
  page1.drawText(`Non classés : ${statsData.stats.totalUnranked}`, { x: c2X + 6, y: curY - 38, size: 5.5, font: fontRegular, color: slateColor });

  // Carte 3 : Moyenne Établissement
  const c3X = c2X + cardW + 6;
  page1.drawRectangle({ x: c3X, y: curY - cardH, width: cardW, height: cardH, color: whiteColor, borderColor: lineColor, borderWidth: 0.8 });
  page1.drawText("MOYENNE ÉCOLE", { x: c3X + 6, y: curY - 10, size: 6, font: fontBold, color: slateColor });
  page1.drawText(`${statsData.stats.overallAverageDisplay} / 20`, { x: c3X + 6, y: curY - 24, size: 12, font: fontBold, color: statsData.stats.overallAverage !== null && statsData.stats.overallAverage >= 10 ? emeraldColor : roseColor });
  page1.drawText(`Filles : ${statsData.stats.girlsAverageDisplay} | Garçons : ${statsData.stats.boysAverageDisplay}`, { x: c3X + 6, y: curY - 38, size: 5.5, font: fontRegular, color: slateColor });

  // Carte 4 : Taux de Réussite
  const c4X = c3X + cardW + 6;
  page1.drawRectangle({ x: c4X, y: curY - cardH, width: cardW, height: cardH, color: whiteColor, borderColor: lineColor, borderWidth: 0.8 });
  page1.drawText("TAUX DE RÉUSSITE", { x: c4X + 6, y: curY - 10, size: 6, font: fontBold, color: slateColor });
  const txStr = statsData.stats.successRate !== null ? `${statsData.stats.successRate.toFixed(1)}%` : "NC";
  page1.drawText(txStr, { x: c4X + 6, y: curY - 24, size: 12, font: fontBold, color: emeraldColor });
  const fTx = statsData.stats.girlsSuccessRate !== null ? `${statsData.stats.girlsSuccessRate.toFixed(1)}%` : "NC";
  const bTx = statsData.stats.boysSuccessRate !== null ? `${statsData.stats.boysSuccessRate.toFixed(1)}%` : "NC";
  page1.drawText(`F : ${fTx} | G : ${bTx}`, { x: c4X + 6, y: curY - 38, size: 5.5, font: fontBold, color: slateColor });

  curY -= cardH + 10;

  // 2b. SYNTHÈSE PAR CYCLE PÉDAGOGIQUE (1er Cycle & 2nd Cycle & Primaire)
  if (statsData.cycleBreakdown.length > 0) {
    const cycHeaderH = 15;
    page1.drawRectangle({ x: startX, y: curY - cycHeaderH, width: contentWidth, height: cycHeaderH, color: rgb(0.18, 0.12, 0.42) });
    page1.drawText("SYNTHÈSE PAR CYCLE PÉDAGOGIQUE — TAUX DE RÉUSSITE DU 1er ET 2nd CYCLE", {
      x: startX + 8, y: curY - 11, size: 7.5, font: fontBold, color: whiteColor
    });
    curY -= cycHeaderH;

    // En-têtes colonnes
    const colC1 = 155; // Nom du cycle
    const colC2 = 65;  // Effectif
    const colC3 = 80;  // Taux Réussite
    const colC4 = 75;  // Taux Échec
    const colC5 = 75;  // Moyenne
    const colC6 = contentWidth - (colC1 + colC2 + colC3 + colC4 + colC5); // Barre de réussite

    page1.drawRectangle({ x: startX, y: curY - 13, width: contentWidth, height: 13, color: headerBgColor });
    page1.drawText("CYCLE PÉDAGOGIQUE", { x: startX + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: slateColor });
    page1.drawText("EFFECTIF", { x: startX + colC1 + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: slateColor });
    page1.drawText("TAUX RÉUSSITE", { x: startX + colC1 + colC2 + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: slateColor });
    page1.drawText("TAUX ÉCHEC", { x: startX + colC1 + colC2 + colC3 + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: slateColor });
    page1.drawText("MOYENNE / 20", { x: startX + colC1 + colC2 + colC3 + colC4 + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: slateColor });
    page1.drawText("PROPORTION ADMIS", { x: startX + colC1 + colC2 + colC3 + colC4 + colC5 + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: slateColor });
    curY -= 13;

    statsData.cycleBreakdown.forEach((cyc, idx) => {
      const isEven = idx % 2 === 0;
      const rH = 14;
      page1.drawRectangle({ x: startX, y: curY - rH, width: contentWidth, height: rH, color: isEven ? whiteColor : zebraBgColor });
      page1.drawLine({ start: { x: startX, y: curY - rH }, end: { x: startX + contentWidth, y: curY - rH }, thickness: 0.4, color: lineColor });

      page1.drawText(cyc.label, { x: startX + 6, y: curY - 10, size: 7, font: fontBold, color: inkColor });
      page1.drawText(`${cyc.totalStudents} él. (${cyc.totalRanked} notés)`, { x: startX + colC1 + 6, y: curY - 10, size: 6.5, font: fontRegular, color: slateColor });

      const isPass = (cyc.successRate ?? 0) >= 50;
      const succDisp = cyc.successRate !== null ? `${cyc.successRate.toFixed(1)}%` : "NC";
      page1.drawText(succDisp, { x: startX + colC1 + colC2 + 6, y: curY - 10, size: 7.5, font: fontBold, color: isPass ? emeraldColor : roseColor });

      const failDisp = cyc.successRate !== null ? `${(100 - cyc.successRate).toFixed(1)}%` : "NC";
      page1.drawText(failDisp, { x: startX + colC1 + colC2 + colC3 + 6, y: curY - 10, size: 7, font: fontBold, color: roseColor });

      page1.drawText(`${cyc.averageDisplay} / 20`, { x: startX + colC1 + colC2 + colC3 + colC4 + 6, y: curY - 10, size: 7, font: fontBold, color: inkColor });

      // Barre graphique de proportion d'admis
      const barX = startX + colC1 + colC2 + colC3 + colC4 + colC5 + 6;
      const barW = colC6 - 12;
      const pctVal = Math.min(100, Math.max(0, cyc.successRate ?? 0));
      page1.drawRectangle({ x: barX, y: curY - 10, width: barW, height: 6, color: rgb(0.9, 0.92, 0.95) });
      if (pctVal > 0) {
        page1.drawRectangle({ x: barX, y: curY - 10, width: (pctVal / 100) * barW, height: 6, color: isPass ? emeraldColor : roseColor });
      }

      curY -= rH;
    });

    curY -= 10;
  }

  // 3. TABLEAU DU TOP 5 DE L'ÉTABLISSEMENT
  page1.drawRectangle({ x: startX, y: curY - 16, width: contentWidth, height: 16, color: inkColor });
  page1.drawText("PALMARÈS DE L'ÉTABLISSEMENT — TOP 5 (LES 5 PREMIERS DE L'ÉCOLE)", {
    x: startX + 8, y: curY - 11.5, size: 7.5, font: fontBold, color: whiteColor
  });
  curY -= 16;

  // En-tête colonnes Top 5
  const colTopRankW = 40;
  const colTopNameW = 230;
  const colTopSexW = 45;
  const colTopClassW = 110;

  page1.drawRectangle({ x: startX, y: curY - 14, width: contentWidth, height: 14, color: headerBgColor });
  page1.drawText("RANG", { x: startX + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("NOM ET PRÉNOMS", { x: startX + colTopRankW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("SEXE", { x: startX + colTopRankW + colTopNameW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("CLASSE", { x: startX + colTopRankW + colTopNameW + colTopSexW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("MOYENNE / 20", { x: startX + colTopRankW + colTopNameW + colTopSexW + colTopClassW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  curY -= 14;

  statsData.top5.forEach((st, idx) => {
    const isEven = idx % 2 === 0;
    const rowH = 14;
    page1.drawRectangle({ x: startX, y: curY - rowH, width: contentWidth, height: rowH, color: isEven ? whiteColor : zebraBgColor });
    page1.drawLine({ start: { x: startX, y: curY - rowH }, end: { x: startX + contentWidth, y: curY - rowH }, thickness: 0.4, color: lineColor });

    const rankLabel = `${st.schoolRank}${st.schoolRank === 1 ? "er" : "e"}`;
    page1.drawText(rankLabel, { x: startX + 6, y: curY - 10, size: 7, font: fontBold, color: idx === 0 ? emeraldColor : inkColor });
    page1.drawText(st.fullName.slice(0, 36), { x: startX + colTopRankW + 6, y: curY - 10, size: 6.5, font: fontBold, color: inkColor });
    page1.drawText(st.gender === "F" ? "Fille" : "Garçon", { x: startX + colTopRankW + colTopNameW + 6, y: curY - 10, size: 6.5, font: fontRegular, color: st.gender === "F" ? rgb(0.7, 0.1, 0.4) : rgb(0.1, 0.3, 0.7) });
    page1.drawText(st.className, { x: startX + colTopRankW + colTopNameW + colTopSexW + 6, y: curY - 10, size: 6.5, font: fontRegular, color: slateColor });
    page1.drawText(`${st.averageDisplay} / 20`, { x: startX + colTopRankW + colTopNameW + colTopSexW + colTopClassW + 6, y: curY - 10, size: 7, font: fontBold, color: emeraldColor });
    curY -= rowH;
  });

  curY -= 12;

  // 4. TABLEAU DES 5 DERNIERS (SUIVI PÉDAGOGIQUE)
  page1.drawRectangle({ x: startX, y: curY - 16, width: contentWidth, height: 16, color: rgb(0.55, 0.1, 0.1) });
  page1.drawText("SUIVI PÉDAGOGIQUE — 5 DERNIERS ÉLÈVES CLASSÉS DE L'ÉCOLE (À ENCADRER)", {
    x: startX + 8, y: curY - 11.5, size: 7.5, font: fontBold, color: whiteColor
  });
  curY -= 16;

  page1.drawRectangle({ x: startX, y: curY - 14, width: contentWidth, height: 14, color: headerBgColor });
  page1.drawText("RANG", { x: startX + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("NOM ET PRÉNOMS", { x: startX + colTopRankW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("SEXE", { x: startX + colTopRankW + colTopNameW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("CLASSE", { x: startX + colTopRankW + colTopNameW + colTopSexW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  page1.drawText("MOYENNE / 20", { x: startX + colTopRankW + colTopNameW + colTopSexW + colTopClassW + 6, y: curY - 10, size: 6.5, font: fontBold, color: slateColor });
  curY -= 14;

  statsData.bottom5.forEach((st, idx) => {
    const isEven = idx % 2 === 0;
    const rowH = 14;
    page1.drawRectangle({ x: startX, y: curY - rowH, width: contentWidth, height: rowH, color: isEven ? whiteColor : zebraBgColor });
    page1.drawLine({ start: { x: startX, y: curY - rowH }, end: { x: startX + contentWidth, y: curY - rowH }, thickness: 0.4, color: lineColor });

    page1.drawText(`${st.schoolRank}e`, { x: startX + 6, y: curY - 10, size: 7, font: fontBold, color: roseColor });
    page1.drawText(st.fullName.slice(0, 36), { x: startX + colTopRankW + 6, y: curY - 10, size: 6.5, font: fontBold, color: inkColor });
    page1.drawText(st.gender === "F" ? "Fille" : "Garçon", { x: startX + colTopRankW + colTopNameW + 6, y: curY - 10, size: 6.5, font: fontRegular, color: st.gender === "F" ? rgb(0.7, 0.1, 0.4) : rgb(0.1, 0.3, 0.7) });
    page1.drawText(st.className, { x: startX + colTopRankW + colTopNameW + colTopSexW + 6, y: curY - 10, size: 6.5, font: fontRegular, color: slateColor });
    page1.drawText(`${st.averageDisplay} / 20`, { x: startX + colTopRankW + colTopNameW + colTopSexW + colTopClassW + 6, y: curY - 10, size: 7, font: fontBold, color: roseColor });
    curY -= rowH;
  });

  curY -= 14;

  // 5. COURBE DE DISTRIBUTION DES MOYENNES (PICS D'EFFECTIFS DE L'ÉCOLE)
  const chartHeight = 85;
  page1.drawRectangle({
    x: startX,
    y: curY - chartHeight,
    width: contentWidth,
    height: chartHeight,
    color: rgb(0.985, 0.988, 1),
    borderColor: rgb(0.82, 0.84, 0.9),
    borderWidth: 0.8,
  });

  page1.drawText("DISTRIBUTION GLOBALE DES MOYENNES DE L'ÉTABLISSEMENT", {
    x: startX + 12, y: curY - 14, size: 7.5, font: fontBold, color: inkColor
  });

  const plotPadLeft = 46;
  const plotPadRight = 46;
  const plotPadBottom = 24;
  const plotPadTop = 26;

  const plotX = startX + plotPadLeft;
  const plotW = contentWidth - (plotPadLeft + plotPadRight);
  const baselineY = curY - chartHeight + plotPadBottom;
  const topY = curY - plotPadTop;
  const plotH = topY - baselineY;

  const maxDistCount = Math.max(...statsData.distribution.map((d) => d.count), 1);
  const stepDistX = plotW / (statsData.distribution.length - 1);

  // Lignes de grille
  [0.33, 0.66, 1.0].forEach((r) => {
    const gy = baselineY + r * plotH;
    page1.drawLine({ start: { x: plotX - 6, y: gy }, end: { x: plotX + plotW + 6, y: gy }, thickness: 0.4, color: rgb(0.88, 0.9, 0.94) });
    const lbl = `${Math.round(maxDistCount * r)} él.`;
    const tw = fontRegular.widthOfTextAtSize(lbl, 5.5);
    page1.drawText(lbl, { x: plotX - 10 - tw, y: gy - 2, size: 5.5, font: fontRegular, color: rgb(0.5, 0.55, 0.65) });
  });

  // Axe X
  page1.drawLine({ start: { x: plotX - 8, y: baselineY }, end: { x: plotX + plotW + 8, y: baselineY }, thickness: 1.2, color: rgb(0.35, 0.4, 0.5) });

  const peakPoints = statsData.distribution.map((d, i) => ({
    x: plotX + i * stepDistX,
    y: baselineY + (d.count / maxDistCount) * plotH,
    d,
  }));

  // Bandes pastel et tiges
  peakPoints.forEach((pt) => {
    const bw = 36;
    if (pt.y > baselineY + 1) {
      page1.drawRectangle({
        x: pt.x - bw / 2, y: baselineY, width: bw, height: pt.y - baselineY, color: rgb(0.92, 0.94, 0.99)
      });
    }
    page1.drawLine({ start: { x: pt.x, y: baselineY }, end: { x: pt.x, y: pt.y }, thickness: 0.8, color: rgb(0.7, 0.75, 0.88) });
  });

  // Ligne de crête épaisse
  for (let i = 0; i < peakPoints.length - 1; i++) {
    page1.drawLine({
      start: { x: peakPoints[i].x, y: peakPoints[i].y },
      end: { x: peakPoints[i + 1].x, y: peakPoints[i + 1].y },
      thickness: 2.6,
      color: inkColor,
    });
  }

  // Marqueurs sommets et étiquettes
  peakPoints.forEach((pt) => {
    page1.drawCircle({ x: pt.x, y: pt.y, size: 4.5, color: inkColor });
    page1.drawCircle({ x: pt.x, y: pt.y, size: 2, color: whiteColor });

    const pct = statsData.stats.totalStudents > 0 ? ((pt.d.count / statsData.stats.totalStudents) * 100).toFixed(0) : "0";
    const textVal = `${pt.d.count} él. [${pct}%]`;
    const tw = fontBold.widthOfTextAtSize(textVal, 6.5);

    page1.drawRectangle({ x: pt.x - tw / 2 - 3, y: pt.y + 4, width: tw + 6, height: 10, color: rgb(0.95, 0.96, 1), borderColor: inkColor, borderWidth: 0.5 });
    page1.drawText(textVal, { x: pt.x - tw / 2, y: pt.y + 6.5, size: 6.5, font: fontBold, color: inkColor });

    // Tranche et label sous l'axe
    const rW = fontBold.widthOfTextAtSize(pt.d.range, 6.5);
    page1.drawText(pt.d.range, { x: pt.x - rW / 2, y: baselineY - 10, size: 6.5, font: fontBold, color: rgb(0.12, 0.12, 0.2) });
    const lW = fontRegular.widthOfTextAtSize(pt.d.label, 5.5);
    page1.drawText(pt.d.label, { x: pt.x - lW / 2, y: baselineY - 18, size: 5.5, font: fontRegular, color: slateColor });
  });

  // Pied de page Page 1
  page1.drawLine({ start: { x: 35, y: 22 }, end: { x: width - 35, y: 22 }, thickness: 0.5, color: lineColor });
  page1.drawText(`Page 1 / 2 — Bilan Statistique Global — ${settings.name}`, { x: startX, y: 13, size: 6, font: fontRegular, color: slateColor });

  // --- PAGE 2 : Tableau Comparatif par Classe & Signatures ---
  const page2 = pdfDoc.addPage([595.28, 841.89]);
  drawWatermark(page2, fontBold, width, height);

  curY = height - 30;

  // En-tête Page 2
  page2.drawText("SYNTHÈSE COMPARATIVE DÉTAILLÉE PAR CLASSE", {
    x: startX, y: curY, size: 10, font: fontBold, color: inkColor
  });
  page2.drawText(`Période : ${periodLabel}  •  Effectif total : ${statsData.stats.totalStudents} élèves`, {
    x: startX, y: curY - 12, size: 7, font: fontRegular, color: slateColor
  });

  curY -= 26;

  // Tableau comparatif regroupé par Cycle Pédagogique
  const colClsName = 110;
  const colClsTot = 45;
  const colClsNot = 45;
  const colClsTxSucc = 65;
  const colClsTxFail = 60;
  const colClsAvg = 65;
  const colClsMaj = contentWidth - (colClsName + colClsTot + colClsNot + colClsTxSucc + colClsTxFail + colClsAvg);

  statsData.cycleBreakdown.forEach((cyc) => {
    const cycClasses = cyc.classes && cyc.classes.length > 0
      ? cyc.classes
      : statsData.classesBreakdown.filter((c) => c.cycle === cyc.label);

    const failPct = cyc.failureRate ?? (cyc.successRate != null ? Math.round((100 - cyc.successRate) * 100) / 100 : null);
    const failPctStr = failPct !== null ? `${failPct.toFixed(1)}%` : "NC";
    const succPctStr = cyc.successRate !== null ? `${cyc.successRate.toFixed(1)}%` : "NC";

    // Bandeau du Cycle
    page2.drawRectangle({ x: startX, y: curY - 14, width: contentWidth, height: 14, color: rgb(0.18, 0.12, 0.42) });
    page2.drawText(
      `${cyc.label.toUpperCase()}   •   RÉUSSITE : ${succPctStr}   •   ÉCHEC : ${failPctStr}   •   MOYENNE : ${cyc.averageDisplay}/20   •   ${cyc.totalStudents} ÉLÈVES`,
      { x: startX + 6, y: curY - 10, size: 6.5, font: fontBold, color: whiteColor }
    );
    curY -= 14;

    // En-tête colonnes du tableau
    page2.drawRectangle({ x: startX, y: curY - 12, width: contentWidth, height: 12, color: headerBgColor });
    page2.drawText("CLASSE", { x: startX + 6, y: curY - 9, size: 6, font: fontBold, color: slateColor });
    page2.drawText("TOTAL", { x: startX + colClsName + 6, y: curY - 9, size: 6, font: fontBold, color: slateColor });
    page2.drawText("NOTÉS", { x: startX + colClsName + colClsTot + 6, y: curY - 9, size: 6, font: fontBold, color: slateColor });
    page2.drawText("TAUX RÉUSSITE", { x: startX + colClsName + colClsTot + colClsNot + 6, y: curY - 9, size: 6, font: fontBold, color: slateColor });
    page2.drawText("TAUX ÉCHEC", { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + 6, y: curY - 9, size: 6, font: fontBold, color: slateColor });
    page2.drawText("MOYENNE", { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + colClsTxFail + 6, y: curY - 9, size: 6, font: fontBold, color: slateColor });
    page2.drawText("MAJOR DE CLASSE", { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + colClsTxFail + colClsAvg + 6, y: curY - 9, size: 6, font: fontBold, color: slateColor });
    curY -= 12;

    if (cycClasses.length === 0) {
      page2.drawRectangle({ x: startX, y: curY - 12, width: contentWidth, height: 12, color: whiteColor });
      page2.drawText("Aucune classe enregistrée dans ce cycle.", { x: startX + 6, y: curY - 9, size: 6, font: fontRegular, color: slateColor });
      curY -= 12;
    } else {
      cycClasses.forEach((cls, idx) => {
        const isEven = idx % 2 === 0;
        const rH = 13;
        page2.drawRectangle({ x: startX, y: curY - rH, width: contentWidth, height: rH, color: isEven ? whiteColor : zebraBgColor });
        page2.drawLine({ start: { x: startX, y: curY - rH }, end: { x: startX + contentWidth, y: curY - rH }, thickness: 0.4, color: lineColor });

        page2.drawText(cls.className, { x: startX + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: inkColor });
        page2.drawText(`${cls.totalStudents}`, { x: startX + colClsName + 6, y: curY - 9.5, size: 6.5, font: fontRegular, color: slateColor });
        page2.drawText(`${cls.rankedCount}`, { x: startX + colClsName + colClsTot + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: inkColor });

        const isClsPass = (cls.successRate ?? 0) >= 50;
        const clsSuccStr = cls.successRate !== null ? `${cls.successRate.toFixed(1)}%` : "NC";
        page2.drawText(clsSuccStr, { x: startX + colClsName + colClsTot + colClsNot + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: isClsPass ? emeraldColor : roseColor });

        const clsFail = cls.failureRate ?? (cls.successRate != null ? Number((100 - cls.successRate).toFixed(1)) : null);
        const clsFailStr = clsFail !== null ? `${clsFail.toFixed(1)}%` : "NC";
        page2.drawText(clsFailStr, { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: roseColor });

        const avgCol = cls.classAverage !== null && cls.classAverage >= 10 ? inkColor : roseColor;
        page2.drawText(`${cls.classAverageDisplay}/20`, { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + colClsTxFail + 6, y: curY - 9.5, size: 6.5, font: fontBold, color: avgCol });

        const majTxt = cls.topStudent ? `${cls.topStudent.name.slice(0, 18)} (${cls.topStudent.display})` : "—";
        page2.drawText(majTxt, { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + colClsTxFail + colClsAvg + 6, y: curY - 9.5, size: 6, font: fontRegular, color: inkColor });

        curY -= rH;
      });
    }

    curY -= 6;
  });

  // Ligne totale établissement
  const totRowH = 16;
  page2.drawRectangle({ x: startX, y: curY - totRowH, width: contentWidth, height: totRowH, color: headerBgColor });
  page2.drawLine({ start: { x: startX, y: curY }, end: { x: startX + contentWidth, y: curY }, thickness: 1, color: inkColor });
  page2.drawLine({ start: { x: startX, y: curY - totRowH }, end: { x: startX + contentWidth, y: curY - totRowH }, thickness: 1, color: inkColor });

  page2.drawText("TOTAL ÉTABLISSEMENT", { x: startX + 6, y: curY - 11.5, size: 7, font: fontBold, color: inkColor });
  page2.drawText(`${statsData.stats.totalStudents}`, { x: startX + colClsName + 6, y: curY - 11.5, size: 7, font: fontBold, color: inkColor });
  page2.drawText(`${statsData.stats.totalRanked}`, { x: startX + colClsName + colClsTot + 6, y: curY - 11.5, size: 7, font: fontBold, color: inkColor });
  const globTx = statsData.stats.successRate !== null ? `${statsData.stats.successRate.toFixed(1)}%` : "NC";
  page2.drawText(globTx, { x: startX + colClsName + colClsTot + colClsNot + 6, y: curY - 11.5, size: 7, font: fontBold, color: emeraldColor });
  const globFailTx = statsData.stats.successRate !== null ? `${(100 - statsData.stats.successRate).toFixed(1)}%` : "NC";
  page2.drawText(globFailTx, { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + 6, y: curY - 11.5, size: 7, font: fontBold, color: roseColor });
  page2.drawText(`${statsData.stats.overallAverageDisplay}/20`, { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + colClsTxFail + 6, y: curY - 11.5, size: 7, font: fontBold, color: inkColor });
  const topMaj = statsData.top5[0] ? `${statsData.top5[0].fullName.slice(0, 18)} (${statsData.top5[0].averageDisplay})` : "—";
  page2.drawText(topMaj, { x: startX + colClsName + colClsTot + colClsNot + colClsTxSucc + colClsTxFail + colClsAvg + 6, y: curY - 11.5, size: 6, font: fontRegular, color: inkColor });
  curY -= totRowH + 20;

  // Signatures et validation en bas de page 2
  const sigBoxW = 240;
  const sigBoxH = 65;

  // Box 1 : Directeur des Études (gauche)
  page2.drawRectangle({ x: startX, y: curY - sigBoxH, width: sigBoxW, height: sigBoxH, color: whiteColor, borderColor: lineColor, borderWidth: 0.8 });
  page2.drawText("Le Directeur des Études", { x: startX + 10, y: curY - 14, size: 7, font: fontBold, color: inkColor });
  page2.drawLine({ start: { x: startX + 10, y: curY - 48 }, end: { x: startX + sigBoxW - 10, y: curY - 48 }, thickness: 0.5, color: lineColor });
  page2.drawText("Signature & Date", { x: startX + 10, y: curY - 58, size: 5.5, font: fontRegular, color: slateColor });

  // Box 2 : Principal / Direction Générale (droite)
  const sigRightX = width - startX - sigBoxW;
  page2.drawRectangle({ x: sigRightX, y: curY - sigBoxH, width: sigBoxW, height: sigBoxH, color: whiteColor, borderColor: inkColor, borderWidth: 1 });
  page2.drawText("Le Principal / Chef d'Établissement", { x: sigRightX + 10, y: curY - 14, size: 7, font: fontBold, color: inkColor });
  page2.drawLine({ start: { x: sigRightX + 10, y: curY - 48 }, end: { x: sigRightX + sigBoxW - 10, y: curY - 48 }, thickness: 0.5, color: lineColor });
  page2.drawText("Cachet officiel & Signature", { x: sigRightX + 10, y: curY - 58, size: 5.5, font: fontRegular, color: slateColor });

  // Pied de page Page 2
  page2.drawLine({ start: { x: 35, y: 22 }, end: { x: width - 35, y: 22 }, thickness: 0.5, color: lineColor });
  page2.drawText(`Page 2 / 2 — Bilan Statistique Global — ${settings.name}`, { x: startX, y: 13, size: 6, font: fontRegular, color: slateColor });

  return pdfDoc.save();
}
