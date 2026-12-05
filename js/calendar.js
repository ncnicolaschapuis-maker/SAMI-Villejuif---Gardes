// Calendrier : jours fériés français et génération des créneaux de garde SAMI.
(function () {
  'use strict';
  const SAMI = (window.SAMI = window.SAMI || {});

  const H_LABEL = { '08': '8h–12h', '12': '12h–16h', '16': '16h–20h', '20': '20h–minuit' };
  const HOURS = ['08', '12', '16', '20'];
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const JOURS_C = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
    'septembre', 'octobre', 'novembre', 'décembre'];

  function parse(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
  function iso(dt) { return dt.toISOString().slice(0, 10); }
  function addDays(dt, n) { return new Date(dt.getTime() + n * 86400000); }

  // Dimanche de Pâques (algorithme grégorien anonyme)
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(y, month - 1, day));
  }

  const cache = {};
  function feriesNationaux(y) {
    if (cache[y]) return cache[y];
    const m = {};
    [['01-01', "Jour de l'an"], ['05-01', 'Fête du travail'], ['05-08', 'Victoire 1945'],
      ['07-14', 'Fête nationale'], ['08-15', 'Assomption'], ['11-01', 'Toussaint'],
      ['11-11', 'Armistice'], ['12-25', 'Noël']].forEach(([md, n]) => { m[y + '-' + md] = n; });
    const e = easter(y);
    m[iso(addDays(e, 1))] = 'Lundi de Pâques';
    m[iso(addDays(e, 39))] = 'Ascension';
    m[iso(addDays(e, 50))] = 'Lundi de Pentecôte';
    return (cache[y] = m);
  }

  function parseExtra(str) {
    return new Set(String(str || '').split(/[\s,;]+/).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)));
  }

  // Créneaux : semaine 20h-minuit ; samedi 16h-20h + 20h-minuit ;
  // dimanche et jours fériés 8h-12h, 12h-16h, 16h-20h, 20h-minuit.
  function dayInfo(date, extra) {
    const wd = parse(date).getUTCDay();
    const ferie = feriesNationaux(+date.slice(0, 4))[date] || (extra.has(date) ? 'Jour férié' : null);
    let kind, hours;
    if (ferie || wd === 0) { kind = ferie ? 'ferie' : 'dimanche'; hours = ['08', '12', '16', '20']; }
    else if (wd === 6) { kind = 'samedi'; hours = ['16', '20']; }
    else { kind = 'semaine'; hours = ['20']; }
    return { date, wd, ferie, kind, hours, penible: kind !== 'semaine' };
  }

  function days(debut, fin, extraStr) {
    const extra = parseExtra(extraStr), out = [];
    if (!debut || !fin) return out;
    for (let d = parse(debut), end = parse(fin); d <= end; d = addDays(d, 1)) out.push(dayInfo(iso(d), extra));
    return out;
  }

  function slots(debut, fin, extraStr) {
    const out = [];
    days(debut, fin, extraStr).forEach((di, dayIndex) => di.hours.forEach((h, idx) => out.push({
      key: di.date + '|' + h, date: di.date, h, idx, nInDay: di.hours.length,
      dayIndex, kind: di.kind, penible: di.penible
    })));
    return out;
  }

  const MOIS_C = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function fmtLong(date) { const d = parse(date); return `${JOURS_C[d.getUTCDay()]} ${d.getUTCDate()} ${MOIS_C[d.getUTCMonth()]}`; }
  function fmtShort(date) { return date ? date.split('-').reverse().join('/') : ''; }
  function monthLabel(ym) { const [y, m] = ym.split('-').map(Number); return `${MOIS[m - 1]} ${y}`; }

  // Calendrier mensuel (lundi en premier) ; cell(dayInfo) renvoie le HTML d'un jour.
  function monthsHtml(dayList, cell) {
    const byMonth = {};
    dayList.forEach(d => (byMonth[d.date.slice(0, 7)] = byMonth[d.date.slice(0, 7)] || []).push(d));
    return Object.keys(byMonth).map(ym => {
      const first = parse(ym + '-01');
      const lead = (first.getUTCDay() + 6) % 7;
      const dim = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
      const map = {}; byMonth[ym].forEach(d => { map[d.date] = d; });
      let cells = '';
      for (let i = 0; i < lead; i++) cells += '<div class="day empty"></div>';
      for (let n = 1; n <= dim; n++) {
        const dt = ym + '-' + String(n).padStart(2, '0');
        cells += map[dt] ? cell(map[dt]) : `<div class="day out"><span class="dnum">${n}</span></div>`;
      }
      return `<section class="month"><h3>${monthLabel(ym)}</h3><div class="grid7">${
        ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(x => `<div class="dow">${x}</div>`).join('')}${cells}</div></section>`;
    }).join('');
  }

  SAMI.cal = { H_LABEL, HOURS, JOURS, MOIS, parse, iso, addDays, easter, feriesNationaux, days, slots,
    fmtLong, fmtShort, monthLabel, monthsHtml };
})();
