import PDFDocument from 'pdfkit';
import type { ProjectBriefData } from '../db/schema.ts';

export interface PdfGenerationPayload {
  projectId: number;
  version: number;
  projectTitle: string;
  websiteType: string;
  businessCategory: string;
  budgetLabel: string;
  deliveryTimeline: string;
  urgency: string;
  customerName: string;
  customerCompany: string;
  customerEmail: string;
  customerPhone: string;
  customerLocation: string;
  includeCustomerContact: boolean;
  brief: ProjectBriefData;
  attachments: Array<{ fileName: string; category: string; mimeType: string; sizeBytes: number }>;
  requiredSkills: string[];
  preferredTechStack: string[];
  conversation?: Array<{ role: string; content: string; category?: string }>;
}

const COLORS = {
  navy: '#101D35',
  royal: '#315EAB',
  electric: '#5B8DEF',
  bgSoft: '#F5F7FB',
  ink: '#17243A',
  muted: '#64748B',
  border: '#E3E9F2',
  white: '#FFFFFF',
};

function sanitizeColorHex(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export async function generateProjectRequirementPdf(payload: PdfGenerationPayload): Promise<{
  buffer: Buffer;
  fileName: string;
}> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 58, bottom: 58, left: 52, right: 52 },
      bufferPages: true,
      info: {
        Title: `PROJECT REQUIREMENT DOCUMENT — ${payload.projectTitle}`,
        Author: 'BriefReady',
        Subject: `Website Project Specification (v${payload.version})`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => {
      const safeSlug = payload.projectTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48) || `project-${payload.projectId}`;
      resolve({
        buffer: Buffer.concat(chunks),
        fileName: `${safeSlug}-prd-v${payload.version}.pdf`,
      });
    });
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > doc.page.height - doc.page.margins.bottom - 18) {
        doc.addPage();
      }
    };

    const drawSectionHeading = (num: string, title: string) => {
      ensureSpace(54);
      doc.moveDown(0.9);
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.royal).text(`SECTION ${num}`, left, y);
      doc.font('Helvetica-Bold').fontSize(14).fillColor(COLORS.navy).text(title, left, y + 12);
      const lineY = doc.y + 4;
      doc.moveTo(left, lineY).lineTo(left + pageWidth, lineY).strokeColor(COLORS.border).lineWidth(1).stroke();
      doc.y = lineY + 12;
    };

    const drawFieldRow = (label: string, value: unknown) => {
      let str = '';
      if (typeof value === 'string') str = value.trim();
      else if (Array.isArray(value)) str = value.map(String).filter(Boolean).join(', ').trim();
      else if (typeof value === 'number' || typeof value === 'boolean') str = String(value);
      else if (value && typeof value === 'object') str = JSON.stringify(value);
      const displayVal = str || 'Not specified — open to recommendation';
      ensureSpace(34);
      const startY = doc.y;
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.muted).text(label, left, startY, {
        width: 155,
      });
      const valX = left + 165;
      const valWidth = pageWidth - 165;
      doc.font('Helvetica').fontSize(9.5).fillColor(COLORS.ink).text(displayVal, valX, startY, {
        width: valWidth,
        lineGap: 2.5,
      });
      const endY = Math.max(doc.y, startY + 14) + 7;
      doc.moveTo(left, endY).lineTo(left + pageWidth, endY).strokeColor('#EEF2F7').lineWidth(0.5).stroke();
      doc.y = endY + 7;
    };

    const drawBulletList = (label: string, items: string[] | undefined) => {
      if (!items || items.length === 0) {
        drawFieldRow(label, 'None specified');
        return;
      }
      ensureSpace(40);
      const startY = doc.y;
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.muted).text(label, left, startY, {
        width: 155,
      });
      let curY = startY;
      for (const item of items) {
        if (curY > doc.page.height - doc.page.margins.bottom - 20) {
          doc.addPage();
          curY = doc.y;
        }
        doc.circle(left + 169, curY + 4.5, 2).fillColor(COLORS.royal).fill();
        doc.font('Helvetica').fontSize(9.5).fillColor(COLORS.ink).text(item, left + 178, curY, {
          width: pageWidth - 178,
          lineGap: 2,
        });
        curY = doc.y + 3;
      }
      doc.y = curY + 6;
      doc.moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).strokeColor('#EEF2F7').lineWidth(0.5).stroke();
      doc.y += 7;
    };

    // ===== PAGE 1: COVER PAGE =====
    doc.rect(0, 0, doc.page.width, 198).fill(COLORS.navy);
    doc.rect(0, 198, doc.page.width, 5).fill(COLORS.royal);

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#CBD5E1').text('BRIEFREADY', left, 48, {
      characterSpacing: 2.2,
    });
    doc.font('Helvetica').fontSize(9).fillColor('#94A3B8').text(
      `Document Ref #DL-${payload.projectId}  ·  Version ${payload.version}`,
      left,
      66,
    );

    doc.font('Helvetica-Bold').fontSize(26).fillColor(COLORS.white).text(
      'PROJECT REQUIREMENT\nDOCUMENT',
      left,
      102,
      { width: pageWidth, lineGap: 4 },
    );

    doc.font('Helvetica-Bold').fontSize(20).fillColor(COLORS.navy).text(payload.projectTitle, left, 240, {
      width: pageWidth,
      lineGap: 3,
    });

    doc.font('Helvetica').fontSize(11).fillColor(COLORS.muted).text(
      payload.brief.businessPurpose ||
        payload.brief.problemSolved ||
        `${payload.websiteType} for ${payload.businessCategory}`,
      left,
      doc.y + 10,
      { width: pageWidth, lineGap: 4 },
    );

    // Executive snapshot grid on cover
    const cardTop = 365;
    const colW = (pageWidth - 20) / 3;
    const cards = [
      { label: 'WEBSITE CATEGORY', value: payload.websiteType },
      { label: 'ESTIMATED BUDGET', value: payload.budgetLabel || 'To be confirmed' },
      { label: 'DELIVERY TIMELINE', value: payload.deliveryTimeline || 'Flexible' },
    ];
    cards.forEach((card, i) => {
      const cx = left + i * (colW + 10);
      doc.roundedRect(cx, cardTop, colW, 74, 6).fillAndStroke(COLORS.bgSoft, COLORS.border);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLORS.royal).text(card.label, cx + 14, cardTop + 16, {
        width: colW - 28,
      });
      doc.font('Helvetica-Bold').fontSize(11).fillColor(COLORS.navy).text(card.value, cx + 14, cardTop + 34, {
        width: colW - 28,
      });
    });

    // Prepared for block
    doc.roundedRect(left, 470, pageWidth, 128, 6).fillAndStroke(COLORS.white, COLORS.border);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.royal).text('PREPARED FOR', left + 20, 490);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(COLORS.navy).text(
      payload.customerCompany || payload.customerName || 'Project Owner',
      left + 20,
      508,
    );
    const contactLine = payload.includeCustomerContact
      ? [
          payload.customerName ? `Contact: ${payload.customerName}` : null,
          payload.customerEmail ? `Email: ${payload.customerEmail}` : null,
          payload.customerPhone ? `Phone: ${payload.customerPhone}` : null,
          payload.customerLocation ? `Location: ${payload.customerLocation}` : null,
        ]
          .filter(Boolean)
          .join('  ·  ')
      : 'Direct contact details are protected until a freelancer is shortlisted or accepted.';
    doc.font('Helvetica').fontSize(9.5).fillColor(COLORS.muted).text(contactLine, left + 20, 532, {
      width: pageWidth - 40,
      lineGap: 3,
    });
    doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text(
      `Industry: ${payload.brief.industry || payload.businessCategory}   ·   Urgency: ${payload.urgency || 'Standard'}   ·   Generated: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`,
      left + 20,
      564,
      { width: pageWidth - 40 },
    );

    // Subtle bottom disclaimer on cover
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text(
      'Prepared through BriefReady structured discovery. This specification serves as the shared scope reference between client and developer.',
      left,
      doc.page.height - 96,
      { width: pageWidth, align: 'center' },
    );

    // ===== PAGE 2: TABLE OF CONTENTS =====
    doc.addPage();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.royal).text('OVERVIEW', left, doc.y);
    doc.font('Helvetica-Bold').fontSize(19).fillColor(COLORS.navy).text('Table of Contents', left, doc.y + 4);
    doc.moveDown(0.8);
    doc.moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).strokeColor(COLORS.navy).lineWidth(1.5).stroke();
    doc.moveDown(1);

    const tocEntries = [
      ['01', 'Project Overview & Business Objectives'],
      ['02', 'Website Category, Structure & Key Pages'],
      ['03', 'Visual Design, Branding & Colour System'],
      ['04', 'Functional Requirements & Integrations'],
      ['05', 'Technical Architecture & Quality Standards'],
      ['06', 'Content Readiness & Asset Requirements'],
      ['07', 'Budget, Delivery Timeline & Support'],
      ['08', 'Reference Attachments & Special Considerations'],
    ];

    tocEntries.forEach(([num, label]) => {
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(10).fillColor(COLORS.royal).text(num, left, y);
      doc.font('Helvetica-Bold').fontSize(11).fillColor(COLORS.ink).text(label, left + 36, y);
      const lineY = y + 20;
      doc.moveTo(left, lineY).lineTo(left + pageWidth, lineY).strokeColor(COLORS.border).lineWidth(0.5).stroke();
      doc.y = lineY + 12;
    });

    // ===== SECTION 01 =====
    drawSectionHeading('01', 'Project Overview & Business Objectives');
    drawFieldRow('Project Name', payload.brief.projectName || payload.projectTitle);
    drawFieldRow('Industry / Sector', payload.brief.industry || payload.businessCategory);
    drawFieldRow('Purpose & Vision', payload.brief.businessPurpose);
    drawFieldRow('Target Audience', payload.brief.targetAudience);
    drawFieldRow('Problem Solved', payload.brief.problemSolved);
    drawFieldRow('Existing Website', payload.brief.existingWebsite || 'New project / none');

    // ===== SECTION 02 =====
    drawSectionHeading('02', 'Website Category, Structure & Key Pages');
    drawFieldRow('Website Type', payload.brief.websiteType || payload.websiteType);
    if (payload.brief.customWebsiteDescription) {
      drawFieldRow('Custom Concept', payload.brief.customWebsiteDescription);
    }
    drawBulletList('Planned Pages & Structure', payload.brief.websitePages);
    drawFieldRow('Preferred Layout', payload.brief.preferredLayout);

    // ===== SECTION 03 =====
    drawSectionHeading('03', 'Visual Design, Branding & Colour System');
    drawFieldRow('Visual Atmosphere', payload.brief.colorPalette);
    drawFieldRow('Color Mode', payload.brief.colorMode || 'Light mode');
    // Color swatches row
    ensureSpace(54);
    const prim = sanitizeColorHex(payload.brief.primaryColor, COLORS.navy);
    const sec = sanitizeColorHex(payload.brief.secondaryColor, COLORS.royal);
    const swatchY = doc.y + 4;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.muted).text('Selected Swatches', left, swatchY + 6);
    doc.roundedRect(left + 165, swatchY, 28, 22, 4).fillAndStroke(prim, COLORS.border);
    doc.font('Helvetica').fontSize(9).fillColor(COLORS.ink).text(`Primary  ${prim}`, left + 200, swatchY + 6);
    doc.roundedRect(left + 310, swatchY, 28, 22, 4).fillAndStroke(sec, COLORS.border);
    doc.font('Helvetica').fontSize(9).fillColor(COLORS.ink).text(`Secondary  ${sec}`, left + 345, swatchY + 6);
    doc.y = swatchY + 34;

    drawBulletList('Design Style Direction', payload.brief.designStyle);
    drawFieldRow('Typography & Fonts', [payload.brief.typographyPreference, payload.brief.fontStyle].filter(Boolean).join(' · '));
    drawFieldRow('Animations & Transitions', payload.brief.animations);
    drawFieldRow('Colour Grading & Mood', payload.brief.colorGrading);
    drawFieldRow('Imagery Preference', payload.brief.imageryPreference);
    drawFieldRow('Logo Availability', payload.brief.hasLogo === true ? `Yes — ${payload.brief.logoDetails || 'Existing logo available'}` : payload.brief.hasLogo === false ? `Needs creation — ${payload.brief.logoDetails || 'Not available yet'}` : payload.brief.logoDetails);
    drawFieldRow('Brand Guidelines', payload.brief.hasBrandGuidelines === true ? `Yes — ${payload.brief.brandGuidelinesDetails || 'Available'}` : payload.brief.brandGuidelinesDetails || 'Not yet established');
    drawBulletList('Reference Websites', payload.brief.referenceWebsites);

    // ===== SECTION 04 =====
    drawSectionHeading('04', 'Functional Requirements & Integrations');
    drawBulletList('Core Features', payload.brief.features);
    if (payload.brief.featureDetails) {
      drawFieldRow('Feature Specifications', payload.brief.featureDetails);
    }
    drawBulletList('Third-Party Integrations', payload.brief.integrations);
    drawBulletList('Required Skills', payload.requiredSkills);

    // ===== SECTION 05 =====
    drawSectionHeading('05', 'Technical Architecture & Quality Standards');
    drawBulletList('Preferred Tech Stack', payload.preferredTechStack);
    drawFieldRow('Frontend Preference', payload.brief.preferredFrontend);
    drawFieldRow('Backend Preference', payload.brief.preferredBackend);
    drawFieldRow('Database Preference', payload.brief.databasePreference);
    drawFieldRow('Hosting Preference', payload.brief.hostingPreference);
    drawFieldRow('Domain Status', payload.brief.hasDomain);
    drawFieldRow('SEO Requirements', payload.brief.seoRequirements);
    drawFieldRow('Performance Targets', payload.brief.performanceExpectations);
    drawFieldRow('Security Requirements', payload.brief.securityRequirements);
    drawFieldRow('Scalability Expectations', payload.brief.scalabilityExpectations);
    drawFieldRow('Mobile Responsiveness', payload.brief.mobileResponsiveness || 'Fully responsive across desktop, tablet, and mobile');

    // ===== SECTION 06 =====
    drawSectionHeading('06', 'Content Readiness & Asset Requirements');
    if (payload.brief.contentAvailability && Object.keys(payload.brief.contentAvailability).length > 0) {
      for (const [asset, status] of Object.entries(payload.brief.contentAvailability)) {
        drawFieldRow(asset, status);
      }
    } else {
      drawFieldRow('Asset Readiness', 'To be confirmed during kickoff');
    }
    drawBulletList('Freelancer Content Creation', payload.brief.needsContentCreation);

    // ===== SECTION 07 =====
    drawSectionHeading('07', 'Budget, Delivery Timeline & Support');
    drawFieldRow('Estimated Budget', payload.brief.budgetLabel || payload.budgetLabel);
    drawFieldRow('Delivery Timeline', payload.brief.deliveryTimeline || payload.deliveryTimeline);
    drawFieldRow('Preferred Launch Date', payload.brief.preferredDeliveryDate);
    drawFieldRow('Urgency', payload.brief.urgency || payload.urgency);
    drawFieldRow('Future Maintenance', payload.brief.maintenanceNeeded);
    drawFieldRow('Long-Term Support', payload.brief.longTermSupport);

    // ===== SECTION 08 =====
    drawSectionHeading('08', 'Reference Attachments & Special Considerations');
    if (payload.attachments.length > 0) {
      drawBulletList(
        'Uploaded Reference Files',
        payload.attachments.map(
          (a) => `${a.fileName} (${a.category}, ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB)`,
        ),
      );
    } else {
      drawFieldRow('Uploaded Reference Files', 'No files attached yet');
    }
    drawFieldRow('Additional Instructions', payload.brief.additionalNotes);
    drawFieldRow('Special Considerations', payload.brief.specialConsiderations);
    if (payload.brief.openConflicts && payload.brief.openConflicts.length > 0) {
      drawBulletList('Scope Notes to Review', payload.brief.openConflicts);
    }
    if (payload.brief.recommendations && payload.brief.recommendations.length > 0) {
      drawBulletList('Consultant Recommendations', payload.brief.recommendations);
    }

    // ===== SECTION 09 =====
    if (payload.conversation && payload.conversation.length > 0) {
      drawSectionHeading('09', 'AI Discovery Interview Transcript');
      for (const entry of payload.conversation) {
        const speaker = entry.role === 'user' ? 'CUSTOMER' : `AI CONSULTANT${entry.category ? ` (${entry.category})` : ''}`;
        drawFieldRow(speaker, entry.content);
      }
    }

    // Add running header & page numbering on all pages except cover
    const range = doc.bufferedPageRange();
    for (let i = 1; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text('BRIEFREADY  ·  PROJECT REQUIREMENT DOCUMENT', left, 28, {
          width: pageWidth / 2,
          align: 'left',
        })
        .text(payload.projectTitle, left + pageWidth / 2, 28, {
          width: pageWidth / 2,
          align: 'right',
        });
      doc
        .moveTo(left, doc.page.height - 40)
        .lineTo(left + pageWidth, doc.page.height - 40)
        .strokeColor(COLORS.border)
        .lineWidth(0.5)
        .stroke();
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(`Version ${payload.version}`, left, doc.page.height - 32, { align: 'left' })
        .text(`Page ${i + 1} of ${range.count}`, left, doc.page.height - 32, {
          width: pageWidth,
          align: 'right',
        });
    }

    doc.end();
  });
}
