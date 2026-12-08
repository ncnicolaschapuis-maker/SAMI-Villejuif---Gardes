// Répartition automatique des gardes.
//
// Règles appliquées :
//  - jamais de garde sur une indisponibilité (journée entière ou créneau) ;
//  - quota maximal de gardes par médecin sur la période (6 par défaut) ;
//  - équité du nombre total de gardes (au prorata des quotas) ;
//  - équité des gardes de samedi, dimanche et jours fériés ;
//  - un médecin ayant coché l'option « 2, 3 ou 4 créneaux de suite » se voit
//    proposer UNE fois par période un enchaînement sur un jour à plusieurs
//    créneaux (pas de manière systématique) ; sinon, un seul créneau par jour ;
//  - on évite les gardes sur des jours trop rapprochés.
// L'algorithme fait de nombreux essais aléatoires et garde le meilleur.
(function () {
  'use strict';
  const SAMI = (window.SAMI = window.SAMI || {});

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

  // doctors : [{ id, quota, max, blocs:[2,3,4], indispoDays:Set(date), indispoSlots:Set('date|hh') }]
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

    let best = null;
    for (let it = 0; it < iterations; it++) {
      const res = runOnce();
      if (!best || res.cost < best.cost) best = res;
    }
    return best ? { assignments: best.assign, unfilled: best.unfilled, cost: best.cost }
      : { assignments: {}, unfilled: slots.map(s => s.key), cost: Infinity };

    function runOnce() {
      const assign = {};
      const count = new Array(n).fill(0), pen = new Array(n).fill(0);
      const days = D.map(() => new Set()), dIdx = D.map(() => []);
      const blocOk = new Array(n).fill(false);
      const place = (i, s) => {
        assign[s.key] = D[i].id; count[i]++; if (s.penible) pen[i]++;
        days[i].add(s.date); dIdx[i].push(s.dayIndex);
      };

      // Phase 1 : un enchaînement par médecin volontaire (une seule fois)
      const order = shuffle(D.map((_, i) => i).filter(i => D[i].blocs && D[i].blocs.length), r);
      for (const i of order) {
        const sizes = shuffle(D[i].blocs.filter(k => k <= D[i].quota - count[i]), r);
        for (const k of sizes) {
          const cands = [];
          for (const day of multi) {
            if (day.length < k || days[i].has(day[0].date)) continue;
            for (let st = 0; st + k <= day.length; st++) {
              const seg = day.slice(st, st + k);
              if (seg.every(s => !assign[s.key] && av[sIndex.get(s.key)][i])) cands.push(seg);
            }
          }
          if (cands.length) {
            // on privilégie les enchaînements qui contiennent des créneaux souhaités
            const nw = seg => seg.filter(s => wish[sIndex.get(s.key)][i]).length;
            const maxW = Math.max(...cands.map(nw));
            const pool = cands.filter(seg => nw(seg) === maxW);
            pool[Math.floor(r() * pool.length)].forEach(s => place(i, s));
            blocOk[i] = true;
            break;
          }
        }
      }

      // Phase 2 : créneaux restants, les plus difficiles à pourvoir d'abord
      const rest = slots.map((s, si) => ({ s, si, k: availCount[si] - (s.penible ? 2 : 0) + r() * 3 }))
        .filter(o => !assign[o.s.key]).sort((a, b) => a.k - b.k);
      const unfilled = [];
      for (const { s, si } of rest) {
        let bi = -1, bs = Infinity;
        for (let i = 0; i < n; i++) {
          if (!av[si][i] || count[i] >= D[i].quota || days[i].has(s.date)) continue;
          let sc = 4 * (count[i] + 1) / Math.max(target[i], 0.5);
          if (s.penible) sc += 4 * (pen[i] + 1) / Math.max(penTarget[i], 0.5);
          let md = 99;
          for (const x of dIdx[i]) { const dd = Math.abs(x - s.dayIndex); if (dd < md) md = dd; }
          if (md === 1) sc += 3; else if (md === 2) sc += 1.5; else if (md === 3) sc += 0.5;
          if (wish[si][i]) sc -= 5; // créneau souhaité : forte priorité
          sc += r() * 1.2;
          if (sc < bs) { bs = sc; bi = i; }
        }
        if (bi < 0) unfilled.push(s.key); else place(bi, s);
      }

      // Phase 3 : gardes supplémentaires pour les volontaires, sur les créneaux restés libres
      const extra = new Array(n).fill(0);
      if (unfilled.length && volontaires.length) {
        const reste = shuffle(unfilled.splice(0), r);
        for (const key of reste) {
          const si = sIndex.get(key), s = slots[si];
          let bi = -1, bs = Infinity;
          for (const i of volontaires) {
            if (!av[si][i] || count[i] >= D[i].max || days[i].has(s.date)) continue;
            let sc = 4 * (extra[i] + 1) / (D[i].max - D[i].quota); // répartir les suppléments entre volontaires
            let md = 99;
            for (const x of dIdx[i]) { const dd = Math.abs(x - s.dayIndex); if (dd < md) md = dd; }
            if (md === 1) sc += 3; else if (md === 2) sc += 1.5; else if (md === 3) sc += 0.5;
            if (wish[si][i]) sc -= 5;
            sc += r() * 1.2;
            if (sc < bs) { bs = sc; bi = i; }
          }
          if (bi < 0) unfilled.push(key);
          else { place(bi, s); extra[bi]++; }
        }
      }

      // Coût de la solution (plus bas = meilleur)
      let cost = unfilled.length * 1000;
      slots.forEach((s, si) => { const i = D.findIndex(d => d.id === assign[s.key]); if (i >= 0 && wish[si][i]) cost -= 3; });
      for (let i = 0; i < n; i++) {
        // l'équité porte sur les gardes de base ; les suppléments sont répartis entre volontaires
        cost += 2 * (count[i] - extra[i] - target[i]) ** 2 + 2 * (pen[i] - penTarget[i]) ** 2;
        if (extra[i]) cost += 0.5 * (extra[i] / (D[i].max - D[i].quota)) ** 2;
        if (D[i].blocs && D[i].blocs.length && !blocOk[i]) cost += 3;
        const u = [...new Set(dIdx[i])].sort((a, b) => a - b);
        for (let j = 1; j < u.length; j++) {
          const g = u[j] - u[j - 1];
          if (g === 1) cost += 1.5; else if (g === 2) cost += 0.5;
        }
      }
      return { assign, unfilled, cost };
    }
  }

  // Statistiques d'un planning (généré ou modifié à la main)
  function stats(slots, doctors, A) {
    const byId = {}, dmap = {};
    doctors.forEach(d => { byId[d.id] = { count: 0, pen: 0, maxRun: 0, viol: 0, wishOk: 0, wishTotal: 0 }; dmap[d.id] = d; });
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
      });
    });
    return byId;
  }

  SAMI.sched = { generate, stats, isAvail, isWished };
})();
