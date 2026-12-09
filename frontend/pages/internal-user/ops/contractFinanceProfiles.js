import { appPath, getLegacyDryoutHref } from '@bainbridge/shared-routing';
import {
  downloadSoaReportTcPdf,
  fetchPaymentGridTc,
  fetchSoaReportTc,
} from '../../../services/opsTc.js';
import { fetchPaymentGridVc, fetchSoaReport } from '../../../services/opsVc.js';
import { getFixtureTypeLabel } from '../sopf/estimateDetail.constants.js';

const SOC = { label: 'SOC', href: appPath('/internal-user/vc') };
const SPOT_OPS = { label: 'Spot Ops', href: appPath('/internal-user/vc/ops/in-ops-glance') };
const TC_OPS = { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') };

/**
 * Contract Finance and Voyage Cashflow pages per Ops family; the two pages
 * cross-link through financeRoute and cashRoute. backPaths maps the PHP
 * page=1|2|3 context to In Ops / Post Ops / History. grouping picks the
 * opsVcPaymentGridModel grouping. soaPdf(comId) is either a link ({ href })
 * or a backend download ({ download }).
 */
export const CONTRACT_FINANCE_PROFILES = {
  spot: {
    fetchGrid: fetchPaymentGridVc,
    fetchSoaReport,
    backPaths: {
      1: '/internal-user/vc/ops/in-ops-glance',
      2: '/internal-user/vc/ops/in-ops-glance?tab=post-ops',
      3: '/internal-user/vc/ops/in-ops-glance?tab=history',
    },
    breadcrumbs: [SOC, SPOT_OPS, { label: 'Contract Finance' }],
    cashflowBreadcrumbs: [SOC, SPOT_OPS, { label: 'Voyage Cashflow' }],
    financeRoute: '/internal-user/vc/ops/payment-grid',
    cashRoute: '/internal-user/vc/ops/soa-report',
    worksheetRoute: '/internal-user/vc/ops/cost-sheet',
    contractTypeLabel: (data) => getFixtureTypeLabel(data?.fixtureTypeId),
    grouping: 'spot',
    soaPdf: (comId) => ({
      href: getLegacyDryoutHref(`allPdf.php?id=81&comid=${encodeURIComponent(comId)}`),
    }),
  },
  tc: {
    fetchGrid: fetchPaymentGridTc,
    fetchSoaReport: fetchSoaReportTc,
    backPaths: {
      1: '/internal-user/vc/ops-tc/in-ops-glance',
      2: '/internal-user/vc/ops-tc/in-ops-glance?tab=post-ops',
      3: '/internal-user/vc/ops-tc/in-ops-glance?tab=history',
    },
    breadcrumbs: [SOC, TC_OPS, { label: 'Contract Finance' }],
    cashflowBreadcrumbs: [SOC, TC_OPS, { label: 'Voyage Cashflow' }],
    financeRoute: '/internal-user/vc/ops-tc/payment-grid',
    cashRoute: '/internal-user/vc/ops-tc/soa-report',
    worksheetRoute: '/internal-user/vc/ops-tc/cost-sheet',
    contractTypeLabel: (data) => data?.contractType || '',
    grouping: 'tc',
    soaPdf: (comId) => ({ download: () => downloadSoaReportTcPdf(comId) }),
  },
};
