// Répartition automatique des gardes.
//
// Règles STRICTES (jamais enfreintes par la répartition automatique) :
//  - jamais de garde sur une indisponibilité (journée entière ou créneau) ;
//  - nombre maximal de gardes par médecin (quota, + suppléments pour les volontaires) ;
//  - un seul jour de garde à la fois : sauf enchaînement choisi en option, un seul
//    créneau par jour ;
//  - écart minimum de ECART_MIN jours entre deux jours de garde d'un même médecin
//    (ex. garde le lundi → prochaine garde au plus tôt le vendredi) ;
//  - au plus MAX_PAR_MOIS jours de garde par mois et par médecin (un enchaînement
//    de plusieurs créneaux le même jour compte pour un seul jour).
// Préférences (respectées autant que possible) :
//  - équité du nombre total de gardes et des samedis, dimanches et fériés ;
//  - au moins MIN_PAR_MOIS jour de garde par mois (mois complets de la période) ;
//  - créneaux souhaités attribués en priorité ;
//  - un enchaînement (2, 3 ou 4 créneaux) une fois par période pour les volontaires ;
//  - gardes supplémentaires réparties entre les volontaires, après les gardes de base.
// L'algorithme fait de nombreux essais aléatoires et garde le meilleur.
(function () {
  'use strict';
  const SAMI = (window.SAMI = window.SAMI || {});

  const ECART_MIN = 4;
  const MAX_PAR_MOIS = 2;
  const MIN_PAR_MOIS = 1;

  function rng(seed) {
    let s = (seed >>> 0) || 123456789;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function shuffle(a, r) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // Un choix sur un créneau précis l'emporte sur le choix fait pour la journée entière.
  function isAvail(d, s) {
    if (d.indispoSlots.has(s.key)) return false;
    if (d.souhaitSlots && d.souhaitSlots.has(s.key)) return true;
    return !d.indispoDays.has(s.date);
  }
  function isWished(d, s) {
    return isAvail(d, s) && ((d.souhaitDays && d.souhaitDays.has(s.date)) || (d.souhaitSlots && d.souhaitSlots.has(s.key)));
  }

  function groupByDate(slots) {
    const byDate = new Map();
    slots.forEach(s => { if (!byDate.has(s.date)) byDate.set(s.date, []); byDate.get(s.date).push(s); });
    byDate.forEach(a => a.sort((x, y) => x.idx - y.idx));
    return byDate;
  }
  const monthOf = date => date.slice(0, 7);

  // Mois « complets » de la période (au moins 14 jours dedans) : ceux où l'on vise ≥ 1 garde.
  function fullMonths(slots) {
    const nb = {};
    new Set(slots.map(s => s.date)).forEach(d => { nb[monthOf(d)] = (nb[monthOf(d)] || 0) + 1; });
    return Object.keys(nb).filter(m => nb[m] >= 14);
  }

  // doctors : [{ id, quota, max, blocs:[2,3,4], indispoDays, indispoSlots, souhaitDays, souhaitSlots }]
  //   quota = gardes de base ; max = maximum souhaité (gardes supplémentaires possibles au-delà du quota)
  function generate({ slots, doctors, iterations = 400, seed }) {
    const r = rng(seed != null ? seed : (Date.now() ^ Math.floor(Math.random() * 1e9)));
    const D = doctors.map(d => ({ ...d, max: Math.max(d.quota, d.max || 0) })).filter(d => d.max > 0);
    const volontaires = D.map((d, i) => i).filter(i => D[i].max > D[i].quota);
    const n = D.length;
    const multi = [...groupByDate(slots).values()].filter(a => a.length >= 2);
    const sIndex = new Map(slots.map((s, i) => [s.key, i]));
    const cap = D.reduce((a, d) => a + d.quota, 0);
    const T = slots.length, P = slots.filter(s => s.penible).length;
    const target = D.map(d => (cap ? Math.min(d.quota, T * d.quota / cap) : 0));
    const penTarget = D.map(d => (cap ? Math.min(d.quota, P * d.quota / cap) : 0));
    const av = slots.map(s => D.map(d => isAvail(d, s)));
    const wish = slots.map(s => D.map(d => isWished(d, s)));
    const availCount = av.map(row => row.filter(Boolean).length);
    const moisPleins = fullMonths(slots);

    let best = null;
    for (let it = 0; it < iterations; it++) {
      const res = runOnce();
      if (!best || res.cost < best.cost) best = res;
    }
    if (!best) return { assignments: {}, unfilled: slots.map(s => s.key), cost: Infinity };
    if (best.unfilled.length) {
      const imp = improve(best.assign, best.unfilled, 6000);
      return { assignments: imp.A, unfilled: imp.U, cost: best.cost };
    }
    return { assignments: best.assign, unfilled: best.unfilled, cost: best.cost };

    // Optimisation finale des créneaux vides : on force un médecin disponible sur un créneau vide,
    // on retire ses gardes qui gênent (écart, maximum mensuel, quota), puis on tente de les
    // redonner à d'autres. Le changement n'est gardé que s'il n'augmente pas le nombre de vides.
    function improve(assign0, unfilled0, iters) {
      const A = { ...assign0 };
      const idx = new Map(D.map((d, i) => [d.id, i]));
      const held = D.map(() => []);
      slots.forEach(s => { const i = idx.get(A[s.key]); if (i != null) held[i].push(s); });
      const U = new Set(unfilled0);
      let log = null;
      const put = (i, s) => { A[s.key] = D[i].id; held[i].push(s); U.delete(s.key); if (log) log.push([0, i, s]); };
      const take = (i, s) => { delete A[s.key]; held[i].splice(held[i].indexOf(s), 1); U.add(s.key); if (log) log.push([1, i, s]); };
      const undo = () => {
        const l = log; log = null;
        for (let k = l.length - 1; k >= 0; k--) { const [op, i, s] = l[k]; if (op === 0) take(i, s); else put(i, s); }
      };
      const ok = (i, s, lim) => {
        if (!av[sIndex.get(s.key)][i] || held[i].length >= lim) return false;
        const m = monthOf(s.date), mois = new Set();
        for (const g of held[i]) {
          if (g.date === s.date || Math.abs(g.dayIndex - s.dayIndex) < ECART_MIN) return false;
          if (monthOf(g.date) === m) mois.add(g.date);
        }
        return mois.size < MAX_PAR_MOIS;
      };
      const fill = keys => {
        for (const key of keys) {
          if (!U.has(key)) continue;
          const s = slots[sIndex.get(key)];
          let bi = -1, bc = Infinity;
          for (let i = 0; i < n; i++) {
            // d'abord les médecins sous leur quota de base, puis les volontaires
            const c = ok(i, s, D[i].quota) ? held[i].length / D[i].quota : ok(i, s, D[i].max) ? 10 + held[i].length : Infinity;
            if (c < bc) { bc = c; bi = i; }
          }
          if (bi >= 0) put(bi, s);
        }
      };
      fill([...U]);
      for (let it = 0; it < iters && U.size; it++) {
        const keys = [...U];
        const s = slots[sIndex.get(keys[Math.floor(r() * keys.length)])], si = sIndex.get(s.key);
        const cands = D.map((_, i) => i).filter(i => av[si][i] && !held[i].some(g => g.date === s.date));
        if (!cands.length) continue;
        const i = cands[Math.floor(r() * cands.length)];
        const before = U.size, ejected = [];
        log = [];
        const ejectDay = date => held[i].filter(g => g.date === date).forEach(g => { take(i, g); ejected.push(g.key); });
        held[i].filter(g => Math.abs(g.dayIndex - s.dayIndex) < ECART_MIN).map(g => g.date)
          .filter((d, k, a) => a.indexOf(d) === k).forEach(ejectDay);
        let md = [...new Set(held[i].filter(g => monthOf(g.date) === monthOf(s.date)).map(g => g.date))];
        while (md.length >= MAX_PAR_MOIS) { const d = md[Math.floor(r() * md.length)]; ejectDay(d); md = md.filter(x => x !== d); }
        while (held[i].length >= D[i].max) ejectDay(held[i][Math.floor(r() * held[i].length)].date);
        put(i, s);
        fill(shuffle(ejected, r));
        if (U.size > before) undo(); else log = null;
      }
      return { A, U: [...U] };
    }

    function runOnce() {
      const assign = {};
      const count = new Array(n).fill(0), pen = new Array(n).fill(0), extra = new Array(n).fill(0);
      const days = D.map(() => new Set()), dIdx = D.map(() => []), parMois = D.map(() => ({}));
      const held = D.map(() => []); // créneaux attribués à chaque médecin
      const blocOk = new Array(n).fill(false);

      // Le médecin i peut-il prendre une (nouvelle) journée de garde ce jour-là ?
      const dayOk = (i, s) => {
        if (days[i].has(s.date)) return false;
        if ((parMois[i][monthOf(s.date)] || 0) >= MAX_PAR_MOIS) return false;
        for (const x of dIdx[i]) if (Math.abs(x - s.dayIndex) < ECART_MIN) return false;
        return true;
      };
      const place = (i, s) => {
        assign[s.key] = D[i].id; count[i]++; if (s.penible) pen[i]++;
        held[i].push(s);
        if (!days[i].has(s.date)) {
          days[i].add(s.date); dIdx[i].push(s.dayIndex);
          const m = monthOf(s.date); parMois[i][m] = (parMois[i][m] || 0) + 1;
        }
      };
      // Préférences communes : espacer au-delà du minimum, étaler sur les mois, souhaits
      const softScore = (i, s, si) => {
        let sc = 0, md = 99;
        for (const x of dIdx[i]) { const dd = Math.abs(x - s.dayIndex); if (dd < md) md = dd; }
        if (md === ECART_MIN) sc += 1; else if (md === ECART_MIN + 1) sc += 0.5;
        sc += 2 * (parMois[i][monthOf(s.date)] || 0);
        if (wish[si][i]) sc -= 5;
        return sc + r() * 1.2;
      };

      // Phase 1 : un enchaînement par médecin volontaire (une seule fois)
      const order = shuffle(D.map((_, i) => i).filter(i => D[i].blocs && D[i].blocs.length), r);
      for (const i of order) {
        const sizes = shuffle(D[i].blocs.filter(k => k <= D[i].quota - count[i]), r);
        for (const k of sizes) {
          const cands = [];
          for (const day of multi) {
            if (day.length < k || !dayOk(i, day[0])) continue;
            for (let st = 0; st + k <= day.length; st++) {
              const seg = day.slice(st, st + k);
              if (seg.every(s => !assign[s.key] && av[sIndex.get(s.key)][i])) cands.push(seg);
            }
          }
          if (cands.length) {
            const nw = seg => seg.filter(s => wish[sIndex.get(s.key)][i]).length;
            const maxW = Math.max(...cands.map(nw));
            const pool = cands.filter(seg => nw(seg) === maxW);
            pool[Math.floor(r() * pool.length)].forEach(s => place(i, s));
            blocOk[i] = true;
            break;
          }
        }
      }

      // Phase 2 : à chaque étape, on traite le créneau qui a le MOINS de médecins encore
      // possibles (compte tenu des règles), pour ne pas le laisser sans personne.
      const open = slots.map((s, si) => si).filter(si => !assign[slots[si].key]);
      const feas = open.map(si => D.map((_, i) => av[si][i] && count[i] < D[i].quota && dayOk(i, slots[si])));
      const fc = feas.map(row => row.filter(Boolean).length);
      const tie = open.map(() => r());
      const alive = open.map(() => true);
      let unfilled = [];
      for (let step = 0; step < open.length; step++) {
        let pj = -1, pv = Infinity;
        for (let j = 0; j < open.length; j++) {
          if (!alive[j]) continue;
          const v = fc[j] - (slots[open[j]].penible ? 0.5 : 0) + tie[j] * 0.4;
          if (v < pv) { pv = v; pj = j; }
        }
        if (pj < 0) break;
        alive[pj] = false;
        const si = open[pj], s = slots[si];
        let bi = -1, bs = Infinity;
        for (let i = 0; i < n; i++) {
          if (!feas[pj][i]) continue;
          let sc = 4 * (count[i] + 1) / Math.max(target[i], 0.5);
          if (s.penible) sc += 4 * (pen[i] + 1) / Math.max(penTarget[i], 0.5);
          sc += softScore(i, s, si);
          if (sc < bs) { bs = sc; bi = i; }
        }
        if (bi < 0) { unfilled.push(s.key); continue; }
        place(bi, s);
        // mettre à jour les possibilités du médecin choisi pour les créneaux restants
        for (let j = 0; j < open.length; j++) {
          if (!alive[j] || !feas[j][bi]) continue;
          const t = slots[open[j]];
          if (count[bi] >= D[bi].quota || !dayOk(bi, t)) { feas[j][bi] = false; fc[j]--; }
        }
      }

      // Phase 3 : gardes supplémentaires pour les volontaires, sur les créneaux restés libres
      if (unfilled.length && volontaires.length) {
        const reste = shuffle(unfilled, r);
        unfilled = [];
        for (const key of reste) {
          const si = sIndex.get(key), s = slots[si];
          let bi = -1, bs = Infinity;
          for (const i of volontaires) {
            if (!av[si][i] || count[i] >= D[i].max || !dayOk(i, s)) continue;
            const sc = 4 * (extra[i] + 1) / (D[i].max - D[i].quota) + softScore(i, s, si);
            if (sc < bs) { bs = sc; bi = i; }
          }
          if (bi < 0) unfilled.push(key);
          else { place(bi, s); extra[bi]++; }
        }
      }

      // Phase 4 : réparation — pour un créneau vide, déplacer une garde d'un médecin
      // vers un collègue afin de libérer ce médecin pour le créneau vide.
      if (unfilled.length) unfilled = repair(unfilled);

      // Coût de la solution (plus bas = meilleur)
      let cost = unfilled.length * 1000;
      const idx = new Map(D.map((d, i) => [d.id, i]));
      slots.forEach((s, si) => { const i = idx.get(assign[s.key]); if (i != null && wish[si][i]) cost -= 3; });
      for (let i = 0; i < n; i++) {
        cost += 2 * (count[i] - extra[i] - target[i]) ** 2 + 2 * (pen[i] - penTarget[i]) ** 2;
        if (extra[i]) cost += 0.5 * (extra[i] / (D[i].max - D[i].quota)) ** 2;
        if (D[i].blocs && D[i].blocs.length && !blocOk[i]) cost += 3;
        if (count[i] > 0) moisPleins.forEach(m => { if ((parMois[i][m] || 0) < MIN_PAR_MOIS) cost += 2; });
      }
      return { assign, unfilled, cost };

      function unplace(i, s) {
        delete assign[s.key]; count[i]--; if (s.penible) pen[i]--;
        held[i].splice(held[i].indexOf(s), 1);
        if (!held[i].some(x => x.date === s.date)) {
          days[i].delete(s.date); dIdx[i].splice(dIdx[i].indexOf(s.dayIndex), 1);
          parMois[i][monthOf(s.date)]--;
        }
      }
      function repair(keys) {
        const left = [];
        for (const key of keys) {
          const si = sIndex.get(key), s = slots[si];
          let done = false;
          // médecins disponibles pour s mais bloqués par une de leurs gardes (écart / mois / quota)
          for (const i of shuffle(D.map((_, k) => k).filter(k => av[si][k] && !days[k].has(s.date)), r)) {
            const lim = D[i].max;
            // gardes isolées du médecin (on ne déplace pas un enchaînement)
            const mine = held[i].filter(x => !held[i].some(y => y !== x && y.date === x.date));
            for (const g of shuffle(mine, r)) {
              unplace(i, g);
              if (count[i] < lim && dayOk(i, s)) {
                // trouver un autre médecin pour reprendre g
                const gi = sIndex.get(g.key);
                const cands = D.map((_, k) => k).filter(k => k !== i && av[gi][k] && count[k] < D[k].quota && dayOk(k, g));
                if (cands.length) {
                  const k = cands[Math.floor(r() * cands.length)];
                  place(k, g); place(i, s); done = true; break;
                }
              }
              place(i, g); // annuler
            }
            if (done) break;
          }
          if (!done) left.push(key);
        }
        return left;
      }
    }
  }

  // Statistiques et contrôle des règles d'un planning (généré ou modifié à la main)
  function stats(slots, doctors, A) {
    const byId = {}, dmap = {};
    doctors.forEach(d => {
      byId[d.id] = { count: 0, pen: 0, maxRun: 0, viol: 0, wishOk: 0, wishTotal: 0, ecart: 0, mois: 0, moisVides: 0, jours: [] };
      dmap[d.id] = d;
    });
    slots.forEach(s => doctors.forEach(d => { if (isWished(d, s)) byId[d.id].wishTotal++; }));
    groupByDate(slots).forEach(day => {
      let prev = null, run = 0;
      day.forEach(s => {
        const id = A[s.key] || null;
        run = id && id === prev ? run + 1 : (id ? 1 : 0);
        prev = id;
        const st = byId[id];
        if (!st) return;
        st.count++;
        if (s.penible) st.pen++;
        if (run > st.maxRun) st.maxRun = run;
        if (!isAvail(dmap[id], s)) st.viol++;
        if (isWished(dmap[id], s)) st.wishOk++;
        if (!st.jours.some(j => j.date === s.date)) st.jours.push({ date: s.date, dayIndex: s.dayIndex });
      });
    });
    const moisPleins = fullMonths(slots);
    Object.values(byId).forEach(st => {
      st.jours.sort((a, b) => a.dayIndex - b.dayIndex);
      for (let j = 1; j < st.jours.length; j++) if (st.jours[j].dayIndex - st.jours[j - 1].dayIndex < ECART_MIN) st.ecart++;
      const pm = {};
      st.jours.forEach(j => { pm[monthOf(j.date)] = (pm[monthOf(j.date)] || 0) + 1; });
      st.mois = Object.values(pm).filter(v => v > MAX_PAR_MOIS).length;
      st.moisVides = st.count ? moisPleins.filter(m => !pm[m]).length : 0;
    });
    return byId;
  }

  // Le médecin d peut-il prendre le créneau s sans enfreindre l'écart ou le maximum mensuel ?
  // (utilisé pour signaler les choix manuels qui enfreignent les règles)
  function rulesOk(slots, A, id, s) {
    const others = slots.filter(x => x.key !== s.key && A[x.key] === id);
    if (others.some(x => x.date === s.date)) return true; // même jour : enchaînement
    const jours = [...new Set(others.map(x => x.dayIndex))];
    if (jours.some(x => Math.abs(x - s.dayIndex) < ECART_MIN)) return false;
    const mois = new Set(others.filter(x => monthOf(x.date) === monthOf(s.date)).map(x => x.date));
    return mois.size < MAX_PAR_MOIS;
  }

  SAMI.sched = { generate, stats, isAvail, isWished, rulesOk, ECART_MIN, MAX_PAR_MOIS, MIN_PAR_MOIS };
})();
