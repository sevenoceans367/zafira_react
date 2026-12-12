import { appPath } from '@bainbridge/shared-routing';

export function groupPaymentsAppPath() {
  return appPath('/internal-user/vc/group-payments');
}

export function groupPaymentsAddAppPath({ contractType, year } = {}) {
  const search = new URLSearchParams();
  if (contractType === 'tc') search.set('contractType', contractType);
  if (year && year !== 'all') search.set('year', year);
  return groupPaymentsAppPath() + '/add' + (search.size ? '?' + search.toString() : '');
}

export function resolveCombinedSoaPayableHeader(pathname, search = '') {
  const match = String(pathname || '').match(/\/vc\/(group-payments|combined-soa-payable(?:-tc)?)(?:\/(.*))?\/?$/);
  if (!match) return null;

  const page = (match[2] || '').replace(/\/$/, '');
  const isAdd = page === 'add' || page === 'add-tc';
  const isTc = page === 'add-tc' || match[1].endsWith('-tc')
    || new URLSearchParams(search).get('contractType') === 'tc';
  const title = isAdd ? (isTc ? 'Add Payment (TC)' : 'Add Payment')
    : page ? 'Payment Details' : 'Group Payments';

  const breadcrumbs = [{ label: 'SOC', href: appPath('/internal-user/vc') }];
  if (page) breadcrumbs.push({ label: 'Group Payments', href: groupPaymentsAppPath() });

  return { title, currentPage: title, breadcrumbs };
}
