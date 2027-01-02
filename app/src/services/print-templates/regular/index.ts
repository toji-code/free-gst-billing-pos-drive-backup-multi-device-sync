import { NormalizedPrintDocument } from '../helpers';
import { CanonicalRegularTemplateId, getTemplateAccent } from '../types';
import { renderEWayBillTemplate } from './eway-bill';
import {
  renderCorporateTeal,
  renderRule7Statutory,
  renderTallyEinvoice,
  renderVisualStudio,
} from './statutory';
import {
  renderCompactA5,
  renderCrimsonRetail,
  renderModernGarments,
  renderMonoLaser,
  renderSimpleRetail,
  renderSkyExecutive,
  renderWavePremium,
} from './modern';

export { renderEWayBillTemplate };

export function renderRegularTemplate(
  id: CanonicalRegularTemplateId,
  doc: NormalizedPrintDocument,
  accentOverride?: string
): string {
  if (doc.docType === 'eway_bill') {
    return renderEWayBillTemplate(doc);
  }
  const accent = getTemplateAccent(id, 'regular', accentOverride || doc.accentColor);
  switch (id) {
    case 'regular_corporate_teal': return renderCorporateTeal(doc, accent);
    case 'regular_visual_studio': return renderVisualStudio(doc, accent);
    case 'regular_tally_einvoice': return renderTallyEinvoice(doc, accent);
    case 'regular_modern_garments': return renderModernGarments(doc, accent);
    case 'regular_sky_executive': return renderSkyExecutive(doc, accent);
    case 'regular_rule7_statutory': return renderRule7Statutory(doc, accent);
    case 'regular_simple_retail': return renderSimpleRetail(doc, accent);
    case 'regular_wave_premium': return renderWavePremium(doc, accent);
    case 'regular_mono_laser': return renderMonoLaser(doc, accent);
    case 'regular_compact_a5': return renderCompactA5(doc, accent);
    case 'regular_crimson_retail':
    default: return renderCrimsonRetail(doc, accent);
  }
}
