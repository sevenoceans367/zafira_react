import {
  agencyLetterPdfPath,
  fetchAgencyLetterForm,
  fetchAgencyLetterPort,
  saveAgencyLetter,
} from '../../../services/opsVc.js';
import { getFixtureTypeLabel } from '../sopf/estimateDetail.constants.js';

/**
 * Letters page per Ops family. fetchForm / saveLetter / fetchPort call the family's
 * routes; pdfPath(id) is the letter PDF route. backPaths maps the PHP page=1|2|3
 * context to In Ops / Post Ops / History. addPortCall shows the "Add port call"
 * control for families whose port calls are picked by hand (no cost-sheet legs).
 * The app header title and breadcrumbs come from the route resolvers.
 */
export const AGENCY_LETTER_PROFILES = {
  spot: {
    fetchForm: (comId) => fetchAgencyLetterForm(comId, 'spot'),
    saveLetter: (payload) => saveAgencyLetter(payload, 'spot'),
    pdfPath: (genAgencyId) => agencyLetterPdfPath('spot', genAgencyId),
    backPaths: {
      1: '/internal-user/vc/ops/in-ops-glance',
      2: '/internal-user/vc/ops/in-ops-glance?tab=post-ops',
      3: '/internal-user/vc/ops/in-ops-glance?tab=history',
    },
    worksheetRoute: '/internal-user/vc/ops/cost-sheet',
    contractTypeLabel: (form) => getFixtureTypeLabel(form?.fixtureTypeId),
    addPortCall: false,
    emptyMessage: (form) => [
      'No load/discharge ports found on the cost sheet',
      form?.costSheetId ? ` (sheet ${form.costSheetId}` : '',
      form?.legsCount != null ? `, ${form.legsCount} leg(s)` : '',
      form?.costSheetId ? ')' : '',
      '. Add port agents on the FVF cost sheet, then reopen this page.',
    ].join(''),
  },
  tc: {
    fetchForm: (comId) => fetchAgencyLetterForm(comId, 'tc'),
    saveLetter: (payload) => saveAgencyLetter(payload, 'tc'),
    fetchPort: (params) => fetchAgencyLetterPort('tc', params),
    pdfPath: (genAgencyId) => agencyLetterPdfPath('tc', genAgencyId),
    backPaths: {
      1: '/internal-user/vc/ops-tc/in-ops-glance',
      2: '/internal-user/vc/ops-tc/in-ops-glance?tab=post-ops',
      3: '/internal-user/vc/ops-tc/in-ops-glance?tab=history',
    },
    worksheetRoute: '/internal-user/vc/ops-tc/cost-sheet',
    contractTypeLabel: (form) => form?.contractType || '',
    addPortCall: true,
    emptyMessage: () => 'No port calls yet. Pick a port and an agent above, then add the port call to start a letter.',
  },
};
