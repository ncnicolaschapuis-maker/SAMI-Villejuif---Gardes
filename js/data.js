// Accès aux données : Supabase (site en ligne) ou mode démonstration (navigateur).
(function () {
  'use strict';
  const SAMI = (window.SAMI = window.SAMI || {});
  const cfg = window.SAMI_CONFIG || {};
  const clone = x => JSON.parse(JSON.stringify(x));

  // ------------------------------------------------------------ Supabase
  function supabaseApi() {
    if (!window.supabase) throw new Error('La bibliothèque Supabase n’a pas pu être chargée (connexion Internet ?).');
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    const home = () => location.href.split('#')[0];
    async function fetchAll(make) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await make().order('id').range(from, from + 999);
        if (error) throw new Error(error.message);
        out.push(...data);
        if (data.length < 1000) return out;
      }
    }
    return {
      mode: 'supabase',
      async init() {},
      async getCurrentProfile() {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) return null;
        const p = ok(await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle());
        return p || { id: session.user.id, email: session.user.email, nom: '', prenom: '', role: 'medecin', actif: false };
      },
      onAuthChange(cb) {
        sb.auth.onAuthStateChange((event, session) => {
          setTimeout(async () => {
            if (event === 'PASSWORD_RECOVERY') {
              const pw = prompt('Choisissez votre nouveau mot de passe (8 caractères minimum) :');
              if (pw && pw.length >= 8) {
                const { error } = await sb.auth.updateUser({ password: pw });
                alert(error ? 'Erreur : ' + error.message : 'Mot de passe modifié.');
              }
            }
            cb(session ? session.user.id : null);
          }, 0);
        });
      },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async signUp(email, password, nom, prenom) {
        const d = ok(await sb.auth.signUp({ email, password, options: { data: { nom, prenom }, emailRedirectTo: home() } }));
        return !!d.session;
      },
      async resetPassword(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: home() })); },
      async signOut() { await sb.auth.signOut(); },

      async listProfiles() { return ok(await sb.from('profiles').select('*').order('nom')); },
      async updateProfile(id, patch) { ok(await sb.from('profiles').update(patch).eq('id', id)); },

      async listPeriodes() { return ok(await sb.from('periodes').select('*').order('debut', { ascending: false })); },
      async createPeriode(p) { return ok(await sb.from('periodes').insert(p).select().single()); },
      async updatePeriode(id, patch) { ok(await sb.from('periodes').update(patch).eq('id', id)); },
      async deletePeriode(id) { ok(await sb.from('periodes').delete().eq('id', id)); },

      async listIndispos(pid, mid) {
        return fetchAll(() => {
          let q = sb.from('indisponibilites').select('*').eq('periode_id', pid);
          return mid ? q.eq('medecin_id', mid) : q;
        });
      },
      async addIndispo(r) { ok(await sb.from('indisponibilites').insert(r)); },
      async removeIndispo(r) {
        let q = sb.from('indisponibilites').delete()
          .eq('periode_id', r.periode_id).eq('medecin_id', r.medecin_id).eq('date', r.date);
        q = r.creneau == null ? q.is('creneau', null) : q.eq('creneau', r.creneau);
        ok(await q);
      },

      async listAffectations(pid) { return fetchAll(() => sb.from('affectations').select('*').eq('periode_id', pid)); },
      async replaceAffectations(pid, rows) {
        ok(await sb.from('affectations').delete().eq('periode_id', pid));
        if (rows.length) ok(await sb.from('affectations').insert(rows));
      }
    };
  }

  // ------------------------------------------------------------ Démo
  function demoApi() {
    const KEY = 'sami-demo-v4', UKEY = 'sami-demo-user';
    let db;
    const save = () => localStorage.setItem(KEY, JSON.stringify(db));
    const same = (x, r) => x.periode_id == r.periode_id && x.medecin_id === r.medecin_id &&
      x.date === r.date && (x.creneau ?? null) === (r.creneau ?? null);

    function seed() {
      let s = 42;
      const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const noms = [['Martin', 'Sophie'], ['Bernard', 'Lucas'], ['Dubois', 'Camille'], ['Thomas', 'Julien'],
        ['Robert', 'Emma'], ['Richard', 'Hugo'], ['Petit', 'Léa'], ['Durand', 'Antoine'], ['Leroy', 'Chloé'],
        ['Moreau', 'Nicolas'], ['Simon', 'Manon'], ['Laurent', 'Pierre'], ['Lefebvre', 'Julie'],
        ['Michel', 'Thomas'], ['Garcia', 'Sarah'], ['David', 'Maxime'], ['Bertrand', 'Laura'],
        ['Roux', 'Alexandre'], ['Vincent', 'Marie'], ['Fournier', 'Paul'], ['Morel', 'Inès'],
        ['Girard', 'Mathieu'], ['André', 'Clara'], ['Mercier', 'Romain'], ['Blanc', 'Élise']];
      const profiles = [{ id: 'admin', prenom: 'Claire', nom: 'Coordinatrice', email: 'coordination@exemple.fr',
        role: 'admin', actif: true, participe: false, quota: null, opt_bloc2: false, opt_bloc3: false, opt_bloc4: false }];
      noms.forEach(([nom, prenom], i) => profiles.push({
        id: 'm' + (i + 1), nom, prenom, email: `${prenom}.${nom}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') + '@exemple.fr',
        role: 'medecin', actif: true, participe: true, quota: null,
        opt_bloc2: rnd() < 0.3, opt_bloc3: rnd() < 0.15, opt_bloc4: rnd() < 0.1,
        gardes_souhaitees: i === 2 ? 8 : i === 7 ? 10 : i === 12 ? 9 : null
      }));
      const periode = { id: 1, nom: '1er trimestre 2027', debut: '2027-01-01', fin: '2027-03-31',
        quota_defaut: 6, statut: 'saisie', feries_extra: '' };
      const days = SAMI.cal.days(periode.debut, periode.fin, '');
      const indispos = [];
      profiles.filter(p => p.participe).forEach(p => {
        const nd = 4 + Math.floor(rnd() * 8);
        for (let k = 0; k < nd; k++) {
          const d = days[Math.floor(rnd() * days.length)];
          const r = { periode_id: 1, medecin_id: p.id, date: d.date, creneau: null };
          if (!indispos.some(x => same(x, r))) indispos.push(r);
        }
        const ns = Math.floor(rnd() * 4);
        for (let k = 0; k < ns; k++) {
          const d = days[Math.floor(rnd() * days.length)];
          const r = { periode_id: 1, medecin_id: p.id, date: d.date, creneau: d.hours[Math.floor(rnd() * d.hours.length)] };
          if (!indispos.some(x => same(x, r) || (x.medecin_id === p.id && x.date === d.date && !x.creneau))) indispos.push(r);
        }
        const nw = Math.floor(rnd() * 4);
        for (let k = 0; k < nw; k++) {
          const d = days[Math.floor(rnd() * days.length)];
          const r = { periode_id: 1, medecin_id: p.id, date: d.date, creneau: d.hours[Math.floor(rnd() * d.hours.length)], type: 'souhait' };
          if (!indispos.some(x => x.medecin_id === p.id && x.date === d.date)) indispos.push(r);
        }
      });
      indispos.forEach(r => { r.type = r.type || 'indispo'; });
      return { seq: 1, profiles, periodes: [periode], indispos, affectations: [] };
    }

    return {
      mode: 'demo',
      async init() {
        try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
        if (!db) { db = seed(); save(); }
      },
      resetDemo() { localStorage.removeItem(KEY); sessionStorage.removeItem(UKEY); },
      async listDemoUsers() { return clone(db.profiles); },
      async signInAs(id) { sessionStorage.setItem(UKEY, id); },
      async getCurrentProfile() {
        const id = sessionStorage.getItem(UKEY);
        const p = id && db.profiles.find(x => x.id === id);
        return p ? clone(p) : null;
      },
      onAuthChange() {},
      async signOut() { sessionStorage.removeItem(UKEY); },

      async listProfiles() { return clone(db.profiles); },
      async updateProfile(id, patch) { Object.assign(db.profiles.find(p => p.id === id), patch); save(); },
      async addProfile(p) {
        const np = { id: 'm' + Date.now(), role: 'medecin', actif: true, participe: true, quota: null, gardes_souhaitees: null,
          opt_bloc2: false, opt_bloc3: false, opt_bloc4: false, ...p };
        db.profiles.push(np); save(); return clone(np);
      },

      async listPeriodes() { return clone(db.periodes).sort((a, b) => b.debut.localeCompare(a.debut)); },
      async createPeriode(p) { const np = { id: ++db.seq, statut: 'saisie', ...p }; db.periodes.push(np); save(); return clone(np); },
      async updatePeriode(id, patch) { Object.assign(db.periodes.find(p => p.id == id), patch); save(); },
      async deletePeriode(id) {
        db.periodes = db.periodes.filter(p => p.id != id);
        db.indispos = db.indispos.filter(r => r.periode_id != id);
        db.affectations = db.affectations.filter(r => r.periode_id != id);
        save();
      },

      async listIndispos(pid, mid) { return clone(db.indispos.filter(r => r.periode_id == pid && (!mid || r.medecin_id === mid))); },
      async addIndispo(r) { if (!db.indispos.some(x => same(x, r))) db.indispos.push({ type: 'indispo', ...r, creneau: r.creneau ?? null }); save(); },
      async removeIndispo(r) { db.indispos = db.indispos.filter(x => !same(x, r)); save(); },

      async listAffectations(pid) { return clone(db.affectations.filter(a => a.periode_id == pid)); },
      async replaceAffectations(pid, rows) { db.affectations = db.affectations.filter(a => a.periode_id != pid).concat(clone(rows)); save(); }
    };
  }

  // Ajouter « ?demo » à l'adresse du site force le mode démonstration (essais, formation).
  const forceDemo = new URLSearchParams(location.search).has('demo');
  const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !forceDemo;
  try { SAMI.api = configured ? supabaseApi() : demoApi(); }
  catch (e) { SAMI.apiError = e; }
})();
