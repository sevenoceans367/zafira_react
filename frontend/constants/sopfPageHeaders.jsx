import { matchPath } from 'react-router-dom';
import { appPath } from '@bainbridge/shared-routing';
import {
  COA_MODULE_LABELS,
  coaAppPath,
  parseCoaModuleFromPath,
} from './coaModule.js';
import { SOPF_ENTRY_ROUTE } from './sopfSidebarMenu.js';
import {
  parsePeriodContractModuleFromPath,
  periodContractAppPath,
} from './periodContractModule.js';

const HOME = { label: 'Home', href: appPath('/') };
const SOPF = { label: 'SOPF', href: appPath(SOPF_ENTRY_ROUTE) };
const SPOT_BUSINESS = 'Spot Business';

export const SOPF_PAGE_HEADERS = {
  estimate_list: {
    title: SPOT_BUSINESS,
    currentPage: 'Spot Business : Estimate',
    breadcrumbs: [HOME, SOPF, { label: SPOT_BUSINESS }],
  },
  vessel_position: {
    title: 'Open Vessels',
    currentPage: 'Open Vessels',
    breadcrumbs: [HOME, SOPF, { label: 'Open Vessels' }],
  },
  pools: {
    title: 'Pools',
    currentPage: 'Pools',
    breadcrumbs: [HOME, SOPF, { label: 'Pools' }],
  },
  'time-charter': {
    title: 'Time Charter Business',
    currentPage: 'Time Charter Business : Recap',
    breadcrumbs: [HOME, SOPF, { label: 'Time Charter Business' }],
  },
  support_ticket: {
    title: 'Help Desk',
    currentPage: 'Help Desk',
    breadcrumbs: [HOME, SOPF, { label: 'Help Desk' }],
  },
};

const SOPF_ROUTE_PATTERNS = Object.keys(SOPF_PAGE_HEADERS).map(
  (segment) => `/internal-user/sopf/${segment}`,
);

/** COA voyage pages (Running COAs › Voyages): crumbs follow the COA module in returnTo. */
function coaVoyageHeader(params, pageLabel) {
  let runningHref = coaAppPath('sopf', 'running');
  let moduleCrumb = SOPF;
  const returnToRaw = params.get('returnTo') || '';
  if (returnToRaw) {
    try {
      const decoded = decodeURIComponent(returnToRaw);
      if (decoded.startsWith('/internal-user/')) {
        const pathOnly = decoded.split('?')[0];
        const coaModule = parseCoaModuleFromPath(pathOnly);
        runningHref = coaAppPath(coaModule, 'running');
        moduleCrumb = coaModule === 'sopf'
          ? SOPF
          : { label: COA_MODULE_LABELS.vc, href: appPath('/internal-user/vc') };
      }
    } catch {
      /* ignore bad returnTo */
    }
  }
  return {
    title: pageLabel,
    currentPage: pageLabel,
    breadcrumbs: [
      HOME,
      moduleCrumb,
      { label: 'Running COA Business', href: runningHref },
      { label: pageLabel },
    ],
  };
}

function hasCoaParam(params) {
  return Boolean(params.get('coaId') || params.get('coaid'));
}

export function resolveSopfHeader(pathname, search = '') {
  if (pathname.includes('/addestimate')) {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    if (hasCoaParam(params)) return coaVoyageHeader(params, 'New Spot Estimate');
    const isPeriod = Boolean(params.get('periodid') || params.get('periodId'));
    if (isPeriod) {
      let periodModule = 'sopf';
      let periodHref = periodContractAppPath('sopf');
      let moduleCrumb = SOPF;
      const returnToRaw = params.get('returnTo') || '';
      if (returnToRaw) {
        try {
          const decoded = decodeURIComponent(returnToRaw);
          if (decoded.startsWith('/internal-user/')) {
            const pathOnly = decoded.split('?')[0];
            periodModule = parsePeriodContractModuleFromPath(pathOnly);
            periodHref = periodContractAppPath(periodModule);
            moduleCrumb = periodModule === 'sopf'
              ? SOPF
              : { label: 'SOC', href: appPath('/internal-user/vc') };
          }
        } catch {
          /* ignore bad returnTo */
        }
      }
      const listLabel = periodModule === 'sopf' ? 'Period Business' : 'Period';
      return {
        title: 'New Spot Business',
        currentPage: 'New Spot Business',
        breadcrumbs: [
          HOME,
          moduleCrumb,
          { label: listLabel, href: periodHref },
          { label: 'New Spot Business' },
        ],
      };
    }
    return {
      title: 'Spot Estimate',
      currentPage: 'Add Estimate',
      breadcrumbs: [
        HOME,
        SOPF,
        { label: SPOT_BUSINESS, href: appPath('/internal-user/sopf/estimate_list') },
        { label: 'Add Estimate' },
      ],
    };
  }

  if (pathname.includes('/viewestimate')) {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    if (hasCoaParam(params) && params.get('variant') !== 'vc-in') return coaVoyageHeader(params, 'View Estimate');
    if (params.get('variant') === 'vc-in') {
      const parentParams = new URLSearchParams(params);
      parentParams.delete('variant');
      const parentQs = parentParams.toString();
      return {
        title: 'VC-in',
        currentPage: 'VC-in',
        breadcrumbs: [
          HOME,
          SOPF,
          { label: SPOT_BUSINESS, href: appPath('/internal-user/sopf/estimate_list') },
          {
            label: 'View Estimate',
            href: appPath(`/internal-user/sopf/viewestimate${parentQs ? `?${parentQs}` : ''}`),
          },
        ],
      };
    }
    const rttype = String(params.get('rttype') || '');
    if (rttype === '1' || rttype === '3' || rttype === '4') {
      const opsBack = rttype === '3'
        ? { label: 'Spot Post Ops', href: appPath('/internal-user/vc/ops/in-ops-glance?tab=post-ops') }
        : rttype === '4'
          ? { label: 'Voyage History', href: appPath('/internal-user/vc/ops/in-ops-glance?tab=history') }
          : { label: 'Spot Ops', href: appPath('/internal-user/vc/ops/in-ops-glance') };
      return {
        title: 'View Estimate',
        currentPage: 'View Estimate',
        breadcrumbs: [
          HOME,
          { label: 'SOC', href: appPath('/internal-user/vc') },
          { label: 'Spot Ops', href: appPath('/internal-user/vc/ops/in-ops-glance') },
          opsBack,
          { label: 'View Estimate' },
        ],
      };
    }
    return {
      title: 'Spot Estimate',
      currentPage: 'View Estimate',
      breadcrumbs: [
        HOME,
        SOPF,
        { label: SPOT_BUSINESS, href: appPath('/internal-user/sopf/estimate_list') },
        { label: 'View Estimate' },
      ],
    };
  }

  if (pathname.includes('/updateestimate')) {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    if (hasCoaParam(params) && params.get('variant') !== 'vc-in') return coaVoyageHeader(params, 'Edit Estimate');
    if (params.get('variant') === 'vc-in') {
      const parentParams = new URLSearchParams(params);
      parentParams.delete('variant');
      const parentQs = parentParams.toString();
      return {
        title: 'VC-in',
        currentPage: 'VC-in',
        breadcrumbs: [
          HOME,
          SOPF,
          { label: SPOT_BUSINESS, href: appPath('/internal-user/sopf/estimate_list') },
          {
            label: 'Edit Estimate',
            href: appPath(`/internal-user/sopf/updateestimate${parentQs ? `?${parentQs}` : ''}`),
          },
        ],
      };
    }
    return {
      title: 'Spot Estimate',
      currentPage: 'Edit Estimate',
      breadcrumbs: [
        HOME,
        SOPF,
        { label: SPOT_BUSINESS, href: appPath('/internal-user/sopf/estimate_list') },
        { label: 'Edit Estimate' },
      ],
    };
  }

  for (const pattern of SOPF_ROUTE_PATTERNS) {
    if (matchPath({ path: pattern, end: true }, pathname)) {
      const segment = pattern.split('/').pop();
      return SOPF_PAGE_HEADERS[segment];
    }
  }

  return {
    title: 'SOPF',
    currentPage: 'SOPF',
    breadcrumbs: [HOME, SOPF],
  };
}
