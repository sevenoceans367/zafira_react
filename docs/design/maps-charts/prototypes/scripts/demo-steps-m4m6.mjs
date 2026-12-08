// Scripted interactions for the M4 (distance calculator) and M6 (vessel card) clips, used by record-maps.mjs
// in ":demo" mode. Each page has a light and a dark script; `q` is the query string the clip opens with.
// Steps: ['hover', selector] moves the cursor there; ['click', selector]; ['mapHover', lng, lat];
// ['key', 'Escape']; ['select', selector, value]; ['fill', selector, text]; ['wait', ms].
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const routes = JSON.parse(readFileSync(resolve(import.meta.dirname, '../data/m4-routes.json'), 'utf8')).routes;
const capePt = routes.cape.waypoints[Math.floor(routes.cape.waypoints.length * 0.4)];
const V = (name) => `.dk-vessel[aria-label^="${name},"]`;

export const DEMOS = {
  'map-distance-calculator': {
    light: { q: 'style=light', steps: [
      ['wait', 500], ['click', 'input[name=pass][value="7"]'], ['wait', 900],
      ['hover', '.ca-calc-btn'], ['click', '.ca-calc-btn'], ['wait', 1500],
      ['hover', '.ca-use'], ['click', '.ca-use'], ['wait', 900], ['key', 'Escape'], ['wait', 700]] },
    dark: { q: 'style=dark', steps: [
      ['wait', 400], ['select', 'select[name=piracy]', '10004'], ['wait', 900], ['click', '.ca-calc-btn'], ['wait', 1500]] },
  },
  'map-distance-compare': {
    light: { q: 'style=light', steps: [
      ['wait', 100], ['hover', 'thead th[data-key="c2"] .cb-pick-name'], ['wait', 400], ['mapHover', capePt.lng, capePt.lat], ['wait', 300],
      ['click', '[data-edit="new"]'], ['wait', 250], ['fill', '.cb-pop input[name=seca]', '100'], ['click', '.cb-pop [type=submit]'], ['wait', 1100],
      ['click', 'thead th:nth-child(4) .cb-pick-name'], ['wait', 900]] },
    dark: { q: 'style=dark&state=three', steps: [
      ['wait', 400], ['hover', 'thead th[data-key="c3"] .cb-pick-name'], ['wait', 800], ['hover', 'thead th[data-key="c2"] .cb-pick-name'], ['wait', 600],
      ['click', 'thead th[data-key="c2"] .cb-pick-name'], ['wait', 1000]] },
  },
  'map-distance-map-first': {
    light: { q: 'style=light', steps: [
      ['wait', 400], ['hover', '.cc-pass-btn[aria-label^="Suez"]'], ['wait', 800], ['click', '.cc-pass-btn[aria-label^="Suez"]'], ['wait', 2000],
      ['hover', '[data-undo]'], ['click', '[data-undo]'], ['wait', 1400]] },
    dark: { q: 'style=dark', steps: [
      ['wait', 400], ['click', '.cc-more'], ['wait', 500], ['select', '.cc-pop select[name=piracy]', '10004'], ['wait', 300],
      ['click', '.cc-pop [type=submit]'], ['wait', 1600]] },
  },
  'map-distance-inline': {
    light: { q: 'style=light', steps: [
      ['wait', 200], ['click', 'tr[data-leg="2"] .ci-toggle'], ['wait', 1400],
      ['select', '.ci-settings select[name=piracy]', '10004'], ['wait', 700], ['click', '.ci-settings [type=submit]'], ['wait', 1300],
      ['key', 'Escape'], ['wait', 500]] },
    dark: { q: 'style=dark', steps: [
      ['wait', 400], ['click', 'tr[data-leg="3"] .ci-calc-new'], ['wait', 2600]] },
  },
  'map-distance-log': {
    light: { q: 'style=light', steps: [
      ['wait', 400], ['click', '[data-chip="passages"]'], ['wait', 400], ['click', '.ce-pop input[value="7"]'], ['wait', 400], ['key', 'Escape'],
      ['click', '.ce-calc'], ['wait', 1700], ['hover', '.ce-row[data-id="1"] .ce-row-what'], ['wait', 900], ['click', '.ce-row[data-id="1"] .ce-pick input'], ['wait', 800]] },
    dark: { q: 'style=dark&state=log', steps: [
      ['wait', 400], ['hover', '.ce-row[data-id="2"] .ce-row-what'], ['wait', 900], ['click', '.ce-row[data-id="2"] .ce-row-what'], ['wait', 1300]] },
  },
  'map-card-anchored': {
    light: { q: 'style=light', steps: [
      ['wait', 200], ['hover', V('POLYAIGOS')], ['wait', 500], ['click', V('POLYAIGOS')], ['wait', 900],
      ['click', '[data-details]'], ['wait', 1000], ['key', 'Escape'], ['wait', 300], ['key', 'Escape'], ['wait', 200],
      ['click', V('CRANE')], ['wait', 1000]] },
    dark: { q: 'style=dark', steps: [
      ['wait', 400], ['hover', V('OCEAN CHARM')], ['wait', 500], ['click', V('OCEAN CHARM')], ['wait', 1400], ['key', 'Escape'], ['wait', 600]] },
  },
  'map-card-docked': {
    light: { q: 'style=light', steps: [
      ['wait', 100], ['hover', '[data-v="CRANE"]'], ['wait', 500], ['click', V('POLYAIGOS')], ['wait', 1000],
      ['click', '[data-step="1"]'], ['wait', 1000], ['click', '[data-close]'], ['wait', 400]] },
    dark: { q: 'style=dark&state=open', steps: [
      ['wait', 400], ['click', '.m6b-sec:nth-of-type(3) summary'], ['wait', 900], ['key', ']'], ['wait', 1500]] },
  },
  'map-card-sheet': {
    light: { q: 'style=light', steps: [
      ['wait', 100], ['click', V('POLYAIGOS')], ['wait', 1100], ['hover', '[data-stop="to"]'], ['wait', 500], ['click', '[data-stop="to"]'], ['wait', 900],
      ['click', '[data-fold]'], ['wait', 500], ['key', 'Escape'], ['wait', 400]] },
    dark: { q: 'style=dark', steps: [
      ['wait', 400], ['click', V('CRANE')], ['wait', 1600], ['key', 'Escape'], ['wait', 900]] },
  },
  'map-card-pinned': {
    light: { q: 'style=light', steps: [
      ['wait', 100], ['hover', V('POLYAIGOS')], ['wait', 500], ['click', V('POLYAIGOS')], ['wait', 300], ['hover', V('CRANE')], ['wait', 500],
      ['click', V('CRANE')], ['wait', 500], ['click', '.m6d-card[data-v="CRANE"] [data-show]'], ['wait', 1000], ['key', 'Escape'], ['wait', 300]] },
    dark: { q: 'style=dark&state=pinned', steps: [
      ['wait', 400], ['hover', V('OCEAN CHARM')], ['wait', 600], ['click', V('OCEAN CHARM')], ['wait', 1800]] },
  },
  'map-card-list': {
    light: { q: 'style=light', steps: [
      ['wait', 200], ['hover', '[data-v="CRANE"] .m6e-r2'], ['wait', 600], ['click', '[data-v="POLYAIGOS"] .m6e-rowbtn'], ['wait', 1300],
      ['hover', V('OCEAN CHARM')], ['wait', 600], ['click', V('OCEAN CHARM')], ['wait', 1300], ['key', 'Escape'], ['wait', 400]] },
    dark: { q: 'style=dark', steps: [
      ['wait', 300], ['fill', '.m6e-search input', 'kandla'], ['wait', 700], ['click', '[data-v="CRANE"] .m6e-rowbtn'], ['wait', 1600]] },
  },
};
