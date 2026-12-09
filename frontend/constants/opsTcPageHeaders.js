import { appPath } from '@bainbridge/shared-routing';
import { parseOpsTcTab } from '../pages/internal-user/ops/OpsTcStatusTabs.jsx';

const HOME = { label: 'Home', href: appPath('/') };
const SOC = { label: 'SOC', href: appPath('/internal-user/vc') };
const OPS_TC = { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') };

const PAGES = {
  'finalised-fixtures': 'TC Ops',
  'in-ops-glance': 'TC Ops',
  'post-ops': 'TC Ops',
  history: 'TC Ops',
  'year-updation': 'Year Updation-TC',
  checklist: 'Ops Checklist',
  'fixture-note': 'Fixture Note',
  'cost-sheet': 'TC Cost Sheet',
  'agency-letter': 'Letters',
  documents: 'Documents',
  'payment-grid': 'Contract Finance',
  'soa-report': 'Voyage Cashflow',
};

/** Forms opened from Contract Finance; their breadcrumb links back to it. */
const CONTRACT_FINANCE_FORMS = {
  'hire-statement': 'Hire Statement',
  'hire-invoice': 'Hire Invoice',
  'payment-advice': 'Payment Advice',
  'other-invoice': 'Other Invoice',
};

function contractFinanceHref(search) {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const back = new URLSearchParams();
  const comId = params.get('comid') || params.get('comId');
  if (comId) back.set('comid', comId);
  if (params.get('page')) back.set('page', params.get('page'));
  const query = back.toString();
  return appPath(`/internal-user/vc/ops-tc/payment-grid${query ? `?${query}` : ''}`);
}

const GLANCE_TAB_TITLES = {
  ops: 'TC Ops',
  'post-ops': 'Post Ops',
  history: 'Voyage History',
};

export function resolveOpsTcHeader(pathname, search = '') {
  if (!pathname.startsWith('/internal-user/vc/ops-tc')) return null;

  const match = pathname.match(/^\/internal-user\/vc\/ops-tc\/([^/]+)/);
  const pageId = match?.[1];
  const label = PAGES[pageId];

  if (
    pageId === 'checklist'
    || pageId === 'fixture-note'
    || pageId === 'cost-sheet'
    || pageId === 'agency-letter'
    || pageId === 'documents'
    || pageId === 'payment-grid'
    || pageId === 'soa-report'
  ) {
    return {
      title: label,
      currentPage: label,
      breadcrumbs: [
        HOME,
        SOC,
        OPS_TC,
        { label },
      ],
    };
  }

  const formLabel = CONTRACT_FINANCE_FORMS[pageId];
  if (formLabel) {
    return {
      title: formLabel,
      currentPage: formLabel,
      breadcrumbs: [
        HOME,
        SOC,
        OPS_TC,
        { label: 'Contract Finance', href: contractFinanceHref(search) },
      ],
    };
  }

  if (pageId === 'in-ops-glance') {
    const tab = parseOpsTcTab(new URLSearchParams(
      search.startsWith('?') ? search.slice(1) : search,
    ).get('tab'));
    const tabTitle = GLANCE_TAB_TITLES[tab] || 'TC Ops';
    return {
      title: tabTitle,
      currentPage: tabTitle,
      // Post Ops and Voyage History are tabs of the TC Ops hub.
      breadcrumbs: tabTitle === 'TC Ops' ? [HOME, SOC] : [HOME, SOC, OPS_TC],
    };
  }

  if (label) {
    return {
      title: label,
      currentPage: label,
      breadcrumbs: label === 'TC Ops' ? [HOME, SOC] : [HOME, SOC, OPS_TC],
    };
  }

  return {
    title: 'TC Ops',
    currentPage: 'TC Ops',
    breadcrumbs: [HOME, SOC],
  };
}
