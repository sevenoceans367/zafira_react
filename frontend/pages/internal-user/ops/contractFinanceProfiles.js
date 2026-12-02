import { appPath } from '@bainbridge/shared-routing';
import { fetchPaymentGridTc } from '../../../services/opsTc.js';
import { fetchPaymentGridVc } from '../../../services/opsVc.js';
import { getFixtureTypeLabel } from '../sopf/estimateDetail.constants.js';

const SOC = { label: 'SOC', href: appPath('/internal-user/vc') };

/**
 * Contract Finance page per Ops family. backPaths maps the PHP page=1|2|3
 * context to In Ops / Post Ops / History. A null cashRoute hides the
 * Voyage Cashflow button. grouping picks the opsVcPaymentGridModel grouping.
 */
export const CONTRACT_FINANCE_PROFILES = {
  spot: {
    fetchGrid: fetchPaymentGridVc,
    backPaths: {
      1: '/internal-user/vc/ops/in-ops-glance',
      2: '/internal-user/vc/ops/in-ops-glance?tab=post-ops',
      3: '/internal-user/vc/ops/in-ops-glance?tab=history',
    },
    breadcrumbs: [
      SOC,
      { label: 'Spot Ops', href: appPath('/internal-user/vc/ops/in-ops-glance') },
      { label: 'Contract Finance' },
    ],
    cashRoute: '/internal-user/vc/ops/soa-report',
    worksheetRoute: '/internal-user/vc/ops/cost-sheet',
    contractTypeLabel: (data) => getFixtureTypeLabel(data?.fixtureTypeId),
    grouping: 'spot',
  },
  tc: {
    fetchGrid: fetchPaymentGridTc,
    backPaths: {
      1: '/internal-user/vc/ops-tc/in-ops-glance',
      2: '/internal-user/vc/ops-tc/in-ops-glance?tab=post-ops',
      3: '/internal-user/vc/ops-tc/in-ops-glance?tab=history',
    },
    breadcrumbs: [
      SOC,
      { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') },
      { label: 'Contract Finance' },
    ],
    cashRoute: null,
    worksheetRoute: '/internal-user/vc/ops-tc/cost-sheet',
    contractTypeLabel: (data) => data?.contractType || '',
    grouping: 'tc',
  },
};
