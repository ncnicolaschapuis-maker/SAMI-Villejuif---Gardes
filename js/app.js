// Interface du site SAMI.
(function () {
  'use strict';
  const C = SAMI.cal, S = SAMI.sched, API = SAMI.api;
  const app = document.getElementById('app');
  const HOURS = C.HOURS;
  const STATUTS = { saisie: 'Saisie des indisponibilités ouverte', fermee: 'Saisie fermée', publiee: 'Planning publié' };
  const state = { me: null, view: null, periodeId: null, dirty: false, planMine: false };

  // ------------------------------------------------------------ utilitaires
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const display = p => (p ? `${p.prenom || ''} ${p.nom || ''}`.trim() || p.email || '?' : '—');
  const nameOf = p => (p ? `${(p.nom || '').toUpperCase()} ${p.prenom || ''}`.trim() || p.email : '—');
  const byName = (a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr') || (a.prenom || '').localeCompare(b.prenom || '', 'fr');

  function toast(msg, kind) {
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3500);
  }
  async function guard(fn) {
    try { return await fn(); } catch (e) { console.error(e); toast(e.message || String(e), 'err'); }
  }
  function confirmLeave() {
    if (state.dirty && !confirm('Des modifications ne sont pas enregistrées. Les abandonner ?')) return false;
    state.dirty = false;
    return true;
  }
  window.addEventListener('beforeunload', e => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function pickPeriode(periodes, prefer) {
    if (!periodes.length) return null;
    let p = periodes.find(x => x.id == state.periodeId);
    if (!p) p = periodes.find(prefer) || periodes[0];
    state.periodeId = p.id;
    return p;
  }
  function periodeSelect(periodes, current) {
    return `<label class="inline">Période <select id="periode-sel">${periodes.map(p =>
      `<option value="${esc(p.id)}" ${p.id == current ? 'selected' : ''}>${esc(p.nom)} (${C.fmtShort(p.debut)} → ${C.fmtShort(p.fin)})</option>`).join('')}</select></label>`;
  }
  function bindPeriode(el, reload) {
    const sel = el.querySelector('#periode-sel');
    if (sel) sel.onchange = () => {
      if (!confirmLeave()) { sel.value = state.periodeId; return; }
      state.periodeId = sel.value; reload();
    };
  }

  // ------------------------------------------------------------ démarrage
  async function boot() {
    try {
      if (!API) throw SAMI.apiError || new Error('Configuration invalide.');
      await API.init();
      state.me = await API.getCurrentProfile();
    } catch (e) {
      app.innerHTML = `<div class="login card err"><h2>Erreur</h2><p>${esc(e.message)}</p></div>`;
      return;
    }
    render();
    API.onAuthChange(async uid => {
      if ((state.me && state.me.id) === uid) return;
      state.me = uid ? await guard(() => API.getCurrentProfile()) : null;
      state.view = null;
      render();
    });
  }

  function tabsFor(me) {
    const t = [];
    if (me.participe) t.push(['indispos', 'Mes disponibilités'], ['options', 'Mes options']);
    t.push(['planning', 'Planning']);
    if (me.role === 'admin') t.push(['repartition', 'Répartition'], ['periodes', 'Périodes'], ['medecins', 'Médecins']);
    return t;
  }

  function render() {
    if (!state.me) return renderLogin();
    if (!state.me.actif) return renderPending();
    const tabs = tabsFor(state.me);
    if (!tabs.some(t => t[0] === state.view)) state.view = tabs[0][0];
    app.innerHTML = `
      <header class="top no-print">
        <div class="brand"><img src="img/logo-sami.svg" alt="SAMI Val de Marne"></div>
        <nav>${tabs.map(([v, l]) => `<button data-view="${v}" class="${v === state.view ? 'active' : ''}">${l}</button>`).join('')}</nav>
        <div class="who">${esc(display(state.me))}${state.me.role === 'admin' ? ' <span class="badge">admin</span>' : ''}
          <button class="ghost" id="logout">${API.mode === 'demo' ? 'Changer d’utilisateur' : 'Déconnexion'}</button></div>
      </header>
      ${API.mode === 'demo' ? '<div class="demo-banner no-print">Mode démonstration : données fictives enregistrées dans ce navigateur uniquement. <button class="link" id="reset-demo">Réinitialiser la démo</button></div>' : ''}
      <main id="view"><p class="muted">Chargement…</p></main>`;
    app.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
      if (!confirmLeave()) return;
      state.view = b.dataset.view; render();
    });
    app.querySelector('#logout').onclick = async () => {
      if (!confirmLeave()) return;
      await API.signOut(); state.me = null; state.view = null; render();
    };
    const rd = app.querySelector('#reset-demo');
    if (rd) rd.onclick = () => { if (confirm('Effacer toutes les données de démonstration et repartir de zéro ?')) { API.resetDemo(); location.reload(); } };
    const el = app.querySelector('#view');
    VIEWS[state.view](el).catch(e => { console.error(e); el.innerHTML = `<div class="card err">Erreur : ${esc(e.message)}</div>`; });
  }

  // ------------------------------------------------------------ connexion
  async function renderLogin() {
    if (API.mode === 'demo') {
      const users = (await API.listDemoUsers()).sort((a, b) => (b.role === 'admin') - (a.role === 'admin') || byName(a, b));
      app.innerHTML = `<div class="login card"><h1>SAMI – Gardes</h1>
        <p class="muted">Mode démonstration (aucune base de données n’est encore configurée). Choisissez un utilisateur pour essayer le site :</p>
        <div class="userlist">${users.map(u => `<button data-u="${esc(u.id)}">${esc(display(u))} ${u.role === 'admin' ? '<span class="badge">admin – coordination</span>' : ''}</button>`).join('')}</div></div>`;
      app.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => {
        await API.signInAs(b.dataset.u); state.me = await API.getCurrentProfile(); render();
      });
      return;
    }
    let signup = false;
    const draw = () => {
      app.innerHTML = `<div class="login card"><h1>SAMI – Gardes</h1>
        <p class="muted">Maison médicale de garde · répartition des gardes</p>
        <form id="f">
          ${signup ? '<input name="prenom" placeholder="Prénom" required><input name="nom" placeholder="Nom" required>' : ''}
          <input name="email" type="email" placeholder="Adresse e-mail" required autocomplete="email">
          <input name="password" type="password" placeholder="Mot de passe${signup ? ' (8 caractères minimum)' : ''}" required ${signup ? 'minlength="8"' : ''} autocomplete="${signup ? 'new-password' : 'current-password'}">
          <button class="primary">${signup ? 'Créer mon compte' : 'Se connecter'}</button>
        </form>
        <p><button class="link" id="sw">${signup ? 'J’ai déjà un compte' : 'Créer un compte médecin'}</button>
        ${signup ? '' : ' · <button class="link" id="fp">Mot de passe oublié</button>'}</p></div>`;
      const f = app.querySelector('#f');
      f.onsubmit = e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(f));
        guard(async () => {
          if (signup) {
            const logged = await API.signUp(v.email.trim(), v.password, v.nom.trim(), v.prenom.trim());
            if (!logged) {
              app.querySelector('.login').innerHTML = `<h1>Compte créé</h1><p>Un e-mail de confirmation vous a été envoyé à <b>${esc(v.email)}</b>. Cliquez sur le lien qu’il contient, puis revenez vous connecter.</p><p class="muted">Votre compte devra ensuite être validé par la coordination.</p><button class="primary" onclick="location.reload()">Retour à la connexion</button>`;
              return;
            }
          } else {
            await API.signIn(v.email.trim(), v.password);
          }
          state.me = await API.getCurrentProfile(); render();
        });
      };
      app.querySelector('#sw').onclick = () => { signup = !signup; draw(); };
      const fp = app.querySelector('#fp');
      if (fp) fp.onclick = () => {
        const email = f.email.value.trim() || prompt('Votre adresse e-mail :');
        if (email) guard(async () => { await API.resetPassword(email); toast('Si ce compte existe, un e-mail de réinitialisation a été envoyé.'); });
      };
    };
    draw();
  }

  function renderPending() {
    app.innerHTML = `<div class="login card"><h1>Compte en attente</h1>
      <p>Bonjour ${esc(display(state.me))}, votre compte a bien été créé. Il doit maintenant être <b>validé par la coordination</b> de la SAMI avant que vous puissiez saisir vos indisponibilités.</p>
      <button id="lo">Déconnexion</button> <button class="primary" onclick="location.reload()">Actualiser</button></div>`;
    app.querySelector('#lo').onclick = async () => { await API.signOut(); state.me = null; render(); };
  }

  // ------------------------------------------------------------ indisponibilités
  async function viewIndispos(el) {
    const periodes = await API.listPeriodes();
    if (!periodes.length) { el.innerHTML = '<div class="card">Aucune période de garde n’a encore été créée par la coordination.</div>'; return; }
    const p = pickPeriode(periodes, x => x.statut === 'saisie');
    const editable = p.statut === 'saisie';
    const days = C.days(p.debut, p.fin, p.feries_extra);
    const hoursOf = Object.fromEntries(days.map(d => [d.date, d.hours]));
    let rows = await API.listIndispos(p.id, state.me.id);
    let busy = false;

    const typeOf = r => (r.type === 'souhait' ? 'souhait' : 'indispo');
    const draw = () => {
      const dayT = {}, slotT = {};
      rows.forEach(r => { if (r.creneau) slotT[r.date + '|' + r.creneau] = typeOf(r); else dayT[r.date] = typeOf(r); });
      const eff = (date, h) => slotT[date + '|' + h] || dayT[date] || 'dispo';
      const mode = state.dispoMode || 'indispo';
      let nInd = 0, nSou = 0, total = 0;
      days.forEach(d => d.hours.forEach(h => { total++; const e = eff(d.date, h); if (e === 'indispo') nInd++; else if (e === 'souhait') nSou++; }));
      // Jours où au moins un créneau reste possible (un seul créneau par jour en général)
      const nDays = days.filter(d => d.hours.some(h => eff(d.date, h) !== 'indispo')).length;
      const quota = state.me.quota != null ? state.me.quota : p.quota_defaut;
      const alerte = nDays < quota
        ? `<div class="card warn alert-dispo"><b>⚠ Disponibilités insuffisantes :</b> il vous reste <b>${nDays} jour(s)</b> disponible(s) sur cette période, alors que vous devez assurer <b>${quota} gardes</b> (une seule garde par jour en général). Merci de libérer au moins <b>${quota - nDays} jour(s)</b> de plus, sinon des créneaux risquent de rester sans médecin.</div>`
        : '';
      // Règle : au plus la moitié des créneaux de la période peuvent être marqués indisponibles
      const limite = Math.floor(total / 2);
      const reste = Math.max(0, limite - nInd);
      const alerteLimite = nInd > limite
        ? `<div class="card warn alert-dispo"><b>⚠ Trop d’indisponibilités :</b> vous en avez placé <b>${nInd}</b>, alors que le maximum est de <b>${limite}</b> (la moitié des ${total} créneaux de la période). Merci d’en retirer au moins <b>${nInd - limite}</b>.</div>`
        : '';
      const depasse = delta => {
        if (mode !== 'indispo' || delta <= 0 || nInd + delta <= limite) return false;
        toast(`Limite atteinte : au maximum ${limite} créneaux indisponibles sur cette période (la moitié des ${total} créneaux). Il vous en reste ${reste}.`, 'err');
        return true;
      };
      const cell = d => {
        const all = d.hours.map(h => eff(d.date, h));
        const whole = all[0] !== 'dispo' && all.every(x => x === all[0]) ? all[0] : '';
        return `<div class="day k-${d.kind}${whole ? ' whole-' + whole : ''}">
          <button class="dnum" data-day="${d.date}" ${editable ? '' : 'disabled'} title="Journée entière">${+d.date.slice(8)}</button>
          ${d.ferie ? `<span class="fer" title="${esc(d.ferie)}">férié</span>` : ''}
          <div class="chips">${d.hours.map(h => { const e = eff(d.date, h); return `<button class="chip ${e}" data-slot="${d.date}|${h}" ${editable ? '' : 'disabled'} title="${C.H_LABEL[h]}">${e === 'souhait' ? '★' : ''}${+h}h</button>`; }).join('')}</div></div>`;
      };
      el.innerHTML = `
        <div class="toolbar">${periodeSelect(periodes, p.id)} <span class="pill st-${p.statut}">${STATUTS[p.statut]}</span></div>
        ${alerte}${alerteLimite}
        <div class="card">
          ${editable ? `
          <div class="modes">Je marque :
            <button data-mode="indispo" class="mode${mode === 'indispo' ? ' sel' : ''}"><span class="chip indispo">✕</span> Indisponible</button>
            <button data-mode="souhait" class="mode${mode === 'souhait' ? ' sel' : ''}"><span class="chip souhait">★</span> Souhaité</button>
          </div>
          <p>Choisissez ci-dessus ce que vous voulez marquer, puis cliquez sur un <b>créneau</b>, ou sur le <b>numéro du jour</b> pour toute la journée. Cliquez à nouveau pour revenir à « disponible ». Tout est enregistré immédiatement.</p>
          <p class="muted"><b>Souhaité</b> = vous aimeriez être de garde ce créneau-là : la répartition essaie de vous le donner en priorité, dans la limite de votre nombre de gardes et de l’équité entre médecins.</p>`
          : '<p>La saisie est fermée pour cette période : vos choix sont affichés en lecture seule.</p>'}
          <p class="compteurs"><span class="${nInd >= limite ? 'hi' : ''}">Indisponibilités : <b>${nInd} / ${limite}</b> maximum${nInd < limite ? ` (il vous en reste ${reste})` : ''}</span> · <b>${nDays}</b> jour(s) disponible(s) pour ${quota} gardes à assurer · <b>${nSou}</b> créneau(x) souhaité(s)</p>
          <p class="muted"> Légende : <span class="chip dispo">disponible</span> <span class="chip indispo">indisponible</span> <span class="chip souhait">★ souhaité</span> · fond bleu = week-end, fond orangé = jour férié.</p>
        </div>
        <div class="months">${C.monthsHtml(days, cell)}</div>`;
      bindPeriode(el, () => viewIndispos(el));
      if (!editable) return;
      el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { state.dispoMode = b.dataset.mode; draw(); });
      const run = fn => guard(async () => {
        if (busy) return; busy = true;
        try { await fn(); rows = await API.listIndispos(p.id, state.me.id); draw(); } finally { busy = false; }
      });
      const base = date => ({ periode_id: p.id, medecin_id: state.me.id, date });
      el.querySelectorAll('[data-day]').forEach(b => b.onclick = () => run(async () => {
        const date = b.dataset.day;
        const all = hoursOf[date].map(h => eff(date, h));
        if (!all.every(x => x === mode) && depasse(all.filter(x => x !== 'indispo').length)) return;
        if (dayT[date]) await API.removeIndispo({ ...base(date), creneau: null });
        for (const h of hoursOf[date]) if (slotT[date + '|' + h]) await API.removeIndispo({ ...base(date), creneau: h });
        if (!all.every(x => x === mode)) await API.addIndispo({ ...base(date), creneau: null, type: mode });
      }));
      el.querySelectorAll('[data-slot]').forEach(b => b.onclick = () => run(async () => {
        const [date, h] = b.dataset.slot.split('|');
        const e = eff(date, h);
        if (e !== mode && depasse(1)) return;
        if (dayT[date]) { // on « éclate » la journée en créneaux individuels
          await API.removeIndispo({ ...base(date), creneau: null });
          for (const x of hoursOf[date]) if (x !== h && !slotT[date + '|' + x]) await API.addIndispo({ ...base(date), creneau: x, type: dayT[date] });
        }
        if (slotT[date + '|' + h]) await API.removeIndispo({ ...base(date), creneau: h });
        if (e !== mode) await API.addIndispo({ ...base(date), creneau: h, type: mode });
      }));
    };
    draw();
  }

  // ------------------------------------------------------------ options
  async function viewOptions(el) {
    const me = state.me;
    const periodes = await API.listPeriodes();
    const quotaTxt = me.quota != null ? me.quota : (periodes[0] ? periodes[0].quota_defaut : 6);
    el.innerHTML = `<div class="card narrow"><h2>Mes options de garde</h2>
      <p>Le samedi (2 créneaux) et les dimanches et jours fériés (4 créneaux), vous pouvez accepter d’<b>enchaîner plusieurs créneaux de suite</b>.
      Si vous cochez une ou plusieurs options, la répartition essaiera de vous attribuer <b>une fois par période</b> un enchaînement de cette durée — ce n’est pas systématique.</p>
      ${[2, 3, 4].map(n => `<label class="check"><input type="checkbox" data-bloc="${n}" ${me['opt_bloc' + n] ? 'checked' : ''}>
        ${n} créneaux de suite (${n * 4} h)${n > 2 ? ' — dimanches et jours fériés uniquement' : ''}</label>`).join('')}
      <p class="muted">Nombre de gardes à assurer par période : <b>${esc(quotaTxt)}</b> (fixé par la coordination).</p></div>
      <div class="card narrow"><h2>Gardes supplémentaires</h2>
      <p>Si vous souhaitez faire <b>plus de gardes</b>, indiquez votre maximum. Vous aurez toujours d’abord vos ${esc(quotaTxt)} gardes comme tout le monde (sauf indisponibilités trop nombreuses). Ensuite, s’il reste des créneaux libres une fois tous les médecins servis, quelques gardes supplémentaires pourront vous être attribuées, dans la limite de ce maximum et de vos disponibilités.</p>
      <label class="check">Nombre maximal de gardes souhaité par période :
        <select id="gardes-max">${[6, 7, 8, 9, 10, 11, 12].map(n => `<option value="${n}" ${(me.gardes_souhaitees || 6) === n ? 'selected' : ''}>${n}${n === 6 ? ' (standard)' : ''}</option>`).join('')}</select></label></div>`;
    el.querySelector('#gardes-max').onchange = e => guard(async () => {
      const v = parseInt(e.target.value, 10);
      const patch = { gardes_souhaitees: v === 6 ? null : v };
      await API.updateProfile(me.id, patch);
      Object.assign(me, patch);
      toast('Préférence enregistrée');
    });
    el.querySelectorAll('[data-bloc]').forEach(cb => cb.onchange = () => guard(async () => {
      const patch = { ['opt_bloc' + cb.dataset.bloc]: cb.checked };
      await API.updateProfile(me.id, patch);
      Object.assign(me, patch);
      toast('Option enregistrée');
    }));
  }

  // ------------------------------------------------------------ planning (lecture)
  async function viewPlanning(el) {
    const isAdmin = state.me.role === 'admin';
    let periodes = await API.listPeriodes();
    if (!isAdmin) periodes = periodes.filter(p => p.statut === 'publiee');
    if (!periodes.length) { el.innerHTML = '<div class="card">Aucun planning n’a encore été publié.</div>'; return; }
    const p = pickPeriode(periodes, x => x.statut === 'publiee');
    const [aff, profiles] = await Promise.all([API.listAffectations(p.id), API.listProfiles()]);
    const pmap = Object.fromEntries(profiles.map(x => [x.id, x]));
    const A = Object.fromEntries(aff.map(a => [a.date + '|' + a.creneau, a.medecin_id]));
    const days = C.days(p.debut, p.fin, p.feries_extra);
    const me = state.me.id;
    const myKeys = Object.keys(A).filter(k => A[k] === me).sort();

    const draw = () => {
      const mine = state.planMine;
      let lastMonth = '';
      const rows = days.filter(d => !mine || d.hours.some(h => A[d.date + '|' + h] === me)).map(d => {
        const ym = d.date.slice(0, 7);
        const head = ym !== lastMonth ? `<tr class="month-row"><td colspan="5">${C.monthLabel(ym)}</td></tr>` : '';
        lastMonth = ym;
        return head + `<tr class="k-${d.kind}"><td class="dcol">${C.fmtLong(d.date)}${d.ferie ? ` <span class="fer-t">${esc(d.ferie)}</span>` : ''}</td>${HOURS.map(h => {
          if (!d.hours.includes(h)) return '<td class="na"></td>';
          const id = A[d.date + '|' + h];
          return `<td class="${!id ? 'empty' : id === me ? 'me' : ''}">${id ? esc(nameOf(pmap[id])) : '—'}</td>`;
        }).join('')}</tr>`;
      }).join('');
      el.innerHTML = `
        <div class="toolbar">${periodeSelect(periodes, p.id)}
          ${isAdmin ? `<span class="pill st-${p.statut}">${STATUTS[p.statut]}</span>` : ''}
          <label class="inline no-print"><input type="checkbox" id="mine" ${mine ? 'checked' : ''}> Mes gardes uniquement</label>
          <span class="spacer"></span>
          ${myKeys.length ? '<button id="ics">📅 Mes gardes vers mon agenda (.ics)</button>' : ''}
          <button id="csv">Exporter (Excel/CSV)</button>
          <button id="print">Imprimer</button>
        </div>
        ${isAdmin && p.statut !== 'publiee' ? '<div class="card warn no-print">Ce planning n’est pas encore publié : seuls les administrateurs le voient.</div>' : ''}
        <p class="print-title">SAMI – Planning des gardes – ${esc(p.nom)}</p>
        ${myKeys.length ? `<p class="muted">Vous avez <b>${myKeys.length}</b> garde(s) sur cette période (surlignées en vert).</p>` : ''}
        <table class="plan"><thead><tr><th>Date</th>${HOURS.map(h => `<th>${C.H_LABEL[h]}</th>`).join('')}</tr></thead><tbody>${rows || '<tr><td colspan="5">Aucune garde.</td></tr>'}</tbody></table>`;
      bindPeriode(el, () => viewPlanning(el));
      el.querySelector('#mine').onchange = e => { state.planMine = e.target.checked; draw(); };
      el.querySelector('#print').onclick = () => window.print();
      el.querySelector('#csv').onclick = () => {
        const lines = [['Date', 'Jour', 'Créneau', 'Médecin', 'E-mail'].join(';')];
        days.forEach(d => d.hours.forEach(h => {
          const pr = pmap[A[d.date + '|' + h]];
          lines.push([C.fmtShort(d.date), C.JOURS[d.wd] + (d.ferie ? ' (férié)' : ''), C.H_LABEL[h], pr ? nameOf(pr) : 'NON COUVERT', pr ? pr.email || '' : ''].join(';'));
        }));
        download(`planning-sami-${p.debut}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
      };
      const ics = el.querySelector('#ics');
      if (ics) ics.onclick = () => {
        const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
        const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SAMI//Gardes//FR', 'CALSCALE:GREGORIAN'];
        myKeys.forEach(k => {
          const [date, h] = k.split('|');
          const start = date.replace(/-/g, '') + 'T' + h + '0000';
          const end = h === '20' ? C.iso(C.addDays(C.parse(date), 1)).replace(/-/g, '') + 'T000000'
            : date.replace(/-/g, '') + 'T' + String(+h + 4).padStart(2, '0') + '0000';
          L.push('BEGIN:VEVENT', `UID:sami-${p.id}-${date}-${h}@sami-gardes`, 'DTSTAMP:' + stamp,
            'DTSTART;TZID=Europe/Paris:' + start, 'DTEND;TZID=Europe/Paris:' + end,
            'SUMMARY:Garde SAMI ' + C.H_LABEL[h].replace('–', '-'), 'END:VEVENT');
        });
        L.push('END:VCALENDAR');
        download(`mes-gardes-sami-${p.debut}.ics`, L.join('\r\n'), 'text/calendar;charset=utf-8');
      };
    };
    draw();
  }

  // ------------------------------------------------------------ répartition (admin)
  async function viewRepartition(el) {
    const periodes = await API.listPeriodes();
    if (!periodes.length) { el.innerHTML = '<div class="card">Créez d’abord une période dans l’onglet « Périodes ».</div>'; return; }
    const p = pickPeriode(periodes, x => x.statut !== 'publiee');
    const [profiles, indispos, aff] = await Promise.all([API.listProfiles(), API.listIndispos(p.id, null), API.listAffectations(p.id)]);
    const pmap = Object.fromEntries(profiles.map(x => [x.id, x]));
    const slots = C.slots(p.debut, p.fin, p.feries_extra);
    const days = C.days(p.debut, p.fin, p.feries_extra);
    const docs = profiles.filter(x => x.actif && x.participe).sort(byName).map(x => ({
      id: x.id, profile: x, quota: x.quota != null ? x.quota : p.quota_defaut,
      max: Math.max(x.quota != null ? x.quota : p.quota_defaut, x.gardes_souhaitees || 0),
      blocs: [2, 3, 4].filter(n => x['opt_bloc' + n]), indispoDays: new Set(), indispoSlots: new Set(),
      souhaitDays: new Set(), souhaitSlots: new Set()
    }));
    const dmap = Object.fromEntries(docs.map(d => [d.id, d]));
    indispos.forEach(r => {
      const d = dmap[r.medecin_id]; if (!d) return;
      const w = r.type === 'souhait';
      if (r.creneau) (w ? d.souhaitSlots : d.indispoSlots).add(r.date + '|' + r.creneau);
      else (w ? d.souhaitDays : d.indispoDays).add(r.date);
    });
    let A = Object.fromEntries(aff.map(a => [a.date + '|' + a.creneau, a.medecin_id]));
    state.dirty = false;
    const slotByKey = Object.fromEntries(slots.map(s => [s.key, s]));
    docs.forEach(d => { d.joursDispo = days.filter(day => day.hours.some(h => S.isAvail(d, slotByKey[day.date + '|' + h]))).length; });
    const manquants = docs.filter(d => d.joursDispo < d.quota);
    const limiteIndispo = Math.floor(slots.length / 2);
    docs.forEach(d => { d.nIndispo = slots.filter(s => !S.isAvail(d, s)).length; });
    const tropIndispo = docs.filter(d => d.nIndispo > limiteIndispo);

    const draw = () => {
      const y = window.scrollY;
      const st = S.stats(slots, docs, A);
      const covered = slots.filter(s => A[s.key]).length;
      const cap = docs.reduce((n, d) => n + d.quota, 0);
      const capMax = docs.reduce((n, d) => n + d.max, 0);
      const pen = slots.filter(s => s.penible).length;
      // Créneaux tenus par chaque médecin, pour vérifier écart et maximum mensuel
      const heldBy = {};
      slots.forEach(x => { const id = A[x.key]; if (id) (heldBy[id] = heldBy[id] || []).push(x); });
      const rulesOk = (id, s) => S.rulesOk(heldBy[id] || [], A, id, s);
      const cellSelect = s => {
        const cur = A[s.key] || '';
        const curDoc = dmap[cur];
        const warn = cur && (!curDoc || !S.isAvail(curDoc, s) || !rulesOk(cur, s));
        const opts = docs.map(d => {
          const ind = !S.isAvail(d, s);
          const regle = !ind && !rulesOk(d.id, s);
          const full = st[d.id].count >= d.max && cur !== d.id;
          return `<option value="${esc(d.id)}" ${cur === d.id ? 'selected' : ''}>${ind ? '⛔ ' : regle ? '⏱ ' : S.isWished(d, s) ? '★ ' : ''}${esc(nameOf(d.profile))} (${st[d.id].count}/${d.quota})${full ? ' – quota atteint' : ''}</option>`;
        }).join('');
        const extra = cur && !curDoc ? `<option value="${esc(cur)}" selected>${esc(nameOf(pmap[cur]))} (non participant)</option>` : '';
        return `<select data-key="${s.key}" class="${!cur ? 'empty' : warn ? 'warn' : ''}"><option value="">— non couvert —</option>${opts}${extra}</select>`;
      };
      let lastMonth = '';
      const rows = days.map(d => {
        const ym = d.date.slice(0, 7);
        const head = ym !== lastMonth ? `<tr class="month-row"><td colspan="5">${C.monthLabel(ym)}</td></tr>` : '';
        lastMonth = ym;
        return head + `<tr class="k-${d.kind}"><td class="dcol">${C.fmtLong(d.date)}${d.ferie ? ` <span class="fer-t">${esc(d.ferie)}</span>` : ''}</td>${HOURS.map(h =>
          d.hours.includes(h) ? `<td>${cellSelect(slotByKey[d.date + '|' + h])}</td>` : '<td class="na"></td>').join('')}</tr>`;
      }).join('');
      const statRows = docs.map(d => {
        const s = st[d.id];
        const low = d.joursDispo < d.quota || d.nIndispo > limiteIndispo;
        return `<tr class="${low ? 'row-low' : ''}"><td>${esc(nameOf(d.profile))}</td>
          <td class="num ${s.count < d.quota && covered < slots.length ? 'lo' : ''}" title="${d.max > d.quota ? `Volontaire : jusqu’à ${d.max} gardes` : ''}">${s.count}/${d.quota}${d.max > d.quota ? ` <span class="plus">↑${d.max}</span>` : ''}</td>
          <td class="num">${s.pen}</td>
          <td class="num">${s.maxRun > 1 ? s.maxRun + ' de suite' : '–'}${d.blocs.length ? ` <span class="muted" title="Options cochées">(${d.blocs.join('/')})</span>` : ''}</td>
          <td class="num ${low ? 'hi' : ''}" title="${d.nIndispo} créneau(x) indisponible(s) sur ${limiteIndispo} autorisés${d.joursDispo < d.quota ? ' — moins de jours disponibles que de gardes à assurer' : ''}">${low ? '⚠ ' : ''}${d.joursDispo}${s.viol ?` <span class="hi" title="Garde(s) placée(s) sur une indisponibilité">⛔${s.viol}</span>` : ''}</td>
          <td class="num">${s.wishTotal ? `${s.wishOk}/${s.wishTotal}` : '–'}</td>
          <td class="num">${s.ecart || s.mois ? `<span class="hi" title="${[s.ecart ? `${s.ecart} écart(s) de moins de ${S.ECART_MIN} jours` : '', s.mois ? `${s.mois} mois avec plus de ${S.MAX_PAR_MOIS} jours de garde` : ''].filter(Boolean).join(' ; ')}">⏱ ${s.ecart + s.mois}</span>` : s.moisVides ? `<span class="lo" title="${s.moisVides} mois sans garde">${s.moisVides} mois vide(s)</span>` : '✓'}</td></tr>`;
      }).join('');
      const kpi = (v, l, bad) => `<div class="kpi${bad ? ' bad' : ''}"><b>${v}</b><span>${l}</span></div>`;
      el.innerHTML = `
        <div class="toolbar">${periodeSelect(periodes, p.id)} <span class="pill st-${p.statut}">${STATUTS[p.statut]}</span>
          <span class="spacer"></span>
          <button id="gen">⚙ Générer automatiquement</button>
          <button id="save" class="primary" ${state.dirty ? '' : 'disabled'}>Enregistrer${state.dirty ? ' *' : ''}</button>
          ${p.statut === 'publiee' ? '<button id="unpub" class="ghost">Dépublier</button>' : '<button id="pub" class="ok">Publier le planning</button>'}
        </div>
        <div class="kpis">
          ${kpi(slots.length, 'créneaux à couvrir')}${kpi(pen, 'dont samedi, dimanche, férié')}
          ${kpi(docs.length, 'médecins participants')}${kpi(cap + (capMax > cap ? ` <small>+${capMax - cap}</small>` : ''), 'capacité (quotas' + (capMax > cap ? ' + suppléments volontaires)' : ')'), capMax < slots.length)}
          ${kpi(covered, 'créneaux attribués')}${kpi(slots.length - covered, 'non couverts', slots.length > covered)}
        </div>
        ${(() => { const v = docs.filter(d => st[d.id].ecart || st[d.id].mois); return v.length ? `<div class="card warn"><b>⏱ Règles d’espacement non respectées</b> (écart minimum de ${S.ECART_MIN} jours, ${S.MAX_PAR_MOIS} jours de garde maximum par mois) : ${v.map(d => esc(nameOf(d.profile))).join(', ')}. Cela vient de modifications manuelles : vérifiez avant d’enregistrer.</div>` : ''; })()}
        ${tropIndispo.length ? `<div class="card warn"><b>⚠ Limite d’indisponibilités dépassée (${limiteIndispo} créneaux maximum, soit la moitié des ${slots.length}) :</b> ${tropIndispo.map(d => `${esc(nameOf(d.profile))} (${d.nIndispo})`).join(', ')}.</div>` : ''}
        ${manquants.length ? `<div class="card warn"><b>⚠ ${manquants.length} médecin(s) ont moins de jours disponibles que de gardes à assurer :</b> ${manquants.map(d => `${esc(nameOf(d.profile))} (${d.joursDispo} j. pour ${d.quota} gardes)`).join(', ')}. Pensez à les relancer avant de générer, sinon des créneaux risquent de rester non couverts.</div>` : ''}
        ${capMax < slots.length ? `<div class="card warn">La capacité totale (${capMax} gardes, suppléments des volontaires compris) est inférieure au nombre de créneaux (${slots.length}) : au moins ${slots.length - capMax} créneau(x) resteront non couverts. Augmentez le quota par défaut de la période (onglet « Périodes ») ou celui de certains médecins (onglet « Médecins »).</div>`
          : cap < slots.length ? `<div class="card info">Les quotas de base (${cap} gardes) ne suffisent pas pour les ${slots.length} créneaux : les ${slots.length - cap} restants seront proposés aux volontaires (${docs.filter(d => d.max > d.quota).map(d => esc(nameOf(d.profile)) + ' ↑' + d.max).join(', ')}).</div>` : ''}
        ${p.statut === 'saisie' ? '<div class="card warn">La saisie des indisponibilités est encore ouverte. Fermez-la dans l’onglet « Périodes » avant de générer la répartition définitive.</div>' : ''}
        <div class="cols">
          <div><table class="plan edit"><thead><tr><th>Date</th>${HOURS.map(h => `<th>${C.H_LABEL[h]}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
          <div class="col-side card"><h3>Équilibre par médecin</h3>
            <table class="list stats"><thead><tr><th>Médecin</th><th>Gardes</th><th title="Samedis, dimanches et fériés">WE/F</th><th>Enchaîn.</th><th title="Jours où le médecin a au moins un créneau disponible">Jours dispo</th><th title="Créneaux souhaités obtenus / souhaités">★ Souhaits</th><th title="Écart de ${S.ECART_MIN} jours minimum, ${S.MIN_PAR_MOIS} à ${S.MAX_PAR_MOIS} jours de garde par mois">Règles</th></tr></thead><tbody>${statRows}</tbody></table>
            <p class="muted">Dans les listes : ⛔ = médecin indisponible, ⏱ = enfreindrait l’écart de ${S.ECART_MIN} jours ou le maximum de ${S.MAX_PAR_MOIS} jours de garde par mois, ★ = médecin qui a souhaité ce créneau. Vous pouvez modifier chaque créneau à la main, puis enregistrer.</p>
          </div>
        </div>`;
      window.scrollTo(0, y);
      bindPeriode(el, () => viewRepartition(el));
      el.querySelectorAll('select[data-key]').forEach(sel => sel.onchange = () => {
        if (sel.value) A[sel.dataset.key] = sel.value; else delete A[sel.dataset.key];
        state.dirty = true; draw();
      });
      el.querySelector('#gen').onclick = e => {
        if (Object.keys(A).length && !confirm('Remplacer la répartition actuelle par une nouvelle répartition automatique ?')) return;
        e.target.disabled = true; e.target.textContent = 'Calcul en cours…';
        setTimeout(() => {
          const res = S.generate({ slots, doctors: docs, iterations: 400 });
          A = { ...res.assignments };
          state.dirty = true; draw();
          toast(`Répartition générée : ${slots.length - res.unfilled.length}/${slots.length} créneaux couverts. Vérifiez puis enregistrez.`);
        }, 30);
      };
      const save = () => API.replaceAffectations(p.id, Object.entries(A).filter(([, v]) => v).map(([k, v]) => {
        const [date, creneau] = k.split('|'); return { periode_id: p.id, date, creneau, medecin_id: v };
      }));
      el.querySelector('#save').onclick = () => guard(async () => { await save(); state.dirty = false; draw(); toast('Planning enregistré'); });
      const pub = el.querySelector('#pub');
      if (pub) pub.onclick = () => guard(async () => {
        if (slots.length > covered && !confirm(`${slots.length - covered} créneau(x) ne sont pas couverts. Publier quand même ?`)) return;
        if (state.dirty) { await save(); state.dirty = false; }
        await API.updatePeriode(p.id, { statut: 'publiee' }); p.statut = 'publiee'; draw();
        toast('Planning publié : les médecins peuvent le consulter.');
      });
      const unpub = el.querySelector('#unpub');
      if (unpub) unpub.onclick = () => guard(async () => {
        await API.updatePeriode(p.id, { statut: 'fermee' }); p.statut = 'fermee'; draw(); toast('Planning dépublié');
      });
    };
    draw();
  }

  // ------------------------------------------------------------ périodes (admin)
  async function viewPeriodes(el) {
    const [periodes, profiles] = await Promise.all([API.listPeriodes(), API.listProfiles()]);
    const parts = profiles.filter(x => x.actif && x.participe);
    const rows = periodes.map(p => {
      const ns = C.slots(p.debut, p.fin, p.feries_extra).length;
      const cap = parts.reduce((n, x) => n + (x.quota != null ? x.quota : p.quota_defaut), 0);
      return `<tr data-id="${esc(p.id)}">
        <td><input data-f="nom" value="${esc(p.nom)}"></td>
        <td>${C.fmtShort(p.debut)} → ${C.fmtShort(p.fin)}</td>
        <td class="num">${ns} <span class="muted">(capacité ${cap})</span></td>
        <td><input data-f="quota_defaut" type="number" min="0" max="60" value="${esc(p.quota_defaut)}"></td>
        <td><input data-f="feries_extra" value="${esc(p.feries_extra || '')}" placeholder="AAAA-MM-JJ, …"></td>
        <td><select data-f="statut">${Object.entries(STATUTS).map(([k, l]) => `<option value="${k}" ${p.statut === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><button class="danger" data-del="1">Supprimer</button></td></tr>`;
    }).join('');
    el.innerHTML = `
      <div class="card"><h2>Nouvelle période de garde</h2>
        <form id="newp" class="form-row">
          <label>Nom <input name="nom" required placeholder="1er trimestre 2027"></label>
          <label>Début <input type="date" name="debut" required></label>
          <label>Fin <input type="date" name="fin" required></label>
          <label>Gardes par médecin <input type="number" name="quota_defaut" value="6" min="0" max="60"></label>
          <label class="grow">Jours fériés supplémentaires (facultatif) <input name="feries_extra" placeholder="AAAA-MM-JJ, séparés par des virgules"></label>
          <button class="primary">Créer</button>
        </form>
        <p class="muted">Les jours fériés nationaux (dont lundi de Pâques, Ascension, lundi de Pentecôte) sont calculés automatiquement et traités comme des dimanches (4 créneaux).</p>
      </div>
      <div class="card"><h2>Périodes</h2>
        ${periodes.length ? `<table class="list"><thead><tr><th>Nom</th><th>Dates</th><th>Créneaux</th><th>Gardes / médecin</th><th>Fériés suppl.</th><th>Statut</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">Aucune période.</p>'}
        <p class="muted">Déroulement : <b>saisie ouverte</b> (les médecins entrent leurs indisponibilités) → <b>saisie fermée</b> (vous générez et ajustez la répartition) → <b>planning publié</b> (visible par tous).</p>
      </div>`;
    const f = el.querySelector('#newp');
    f.onsubmit = e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      if (v.fin < v.debut) { toast('La date de fin doit être après la date de début.', 'err'); return; }
      guard(async () => {
        const np = await API.createPeriode({ nom: v.nom.trim(), debut: v.debut, fin: v.fin,
          quota_defaut: parseInt(v.quota_defaut, 10) || 0, feries_extra: v.feries_extra.trim(), statut: 'saisie' });
        state.periodeId = np.id;
        toast('Période créée : la saisie des indisponibilités est ouverte.');
        viewPeriodes(el);
      });
    };
    el.querySelectorAll('tr[data-id]').forEach(tr => {
      const id = tr.dataset.id;
      tr.querySelectorAll('[data-f]').forEach(inp => inp.onchange = () => guard(async () => {
        const f = inp.dataset.f;
        const val = f === 'quota_defaut' ? (parseInt(inp.value, 10) || 0) : inp.value.trim();
        await API.updatePeriode(id, { [f]: val });
        toast('Enregistré');
        if (f !== 'nom' && f !== 'statut') viewPeriodes(el);
      }));
      tr.querySelector('[data-del]').onclick = () => {
        if (!confirm('Supprimer définitivement cette période, ses indisponibilités et son planning ?')) return;
        guard(async () => { await API.deletePeriode(id); viewPeriodes(el); });
      };
    });
  }

  // ------------------------------------------------------------ médecins (admin)
  async function viewMedecins(el) {
    const profiles = (await API.listProfiles()).sort((a, b) => (a.actif - b.actif) || byName(a, b));
    const pending = profiles.filter(p => !p.actif).length;
    const rows = profiles.map(p => `<tr data-id="${esc(p.id)}" class="${p.actif ? '' : 'pending'}">
      <td><input data-f="nom" value="${esc(p.nom)}" size="12"></td>
      <td><input data-f="prenom" value="${esc(p.prenom)}" size="10"></td>
      <td class="muted">${esc(p.email || '')}</td>
      <td class="c"><input type="checkbox" data-f="actif" ${p.actif ? 'checked' : ''}></td>
      <td class="c"><input type="checkbox" data-f="participe" ${p.participe ? 'checked' : ''}></td>
      <td><select data-f="role"><option value="medecin" ${p.role === 'medecin' ? 'selected' : ''}>Médecin</option><option value="admin" ${p.role === 'admin' ? 'selected' : ''}>Admin</option></select></td>
      <td><input type="number" data-f="quota" min="0" max="60" value="${p.quota ?? ''}" placeholder="défaut"></td>
      <td><input type="number" data-f="gardes_souhaitees" min="0" max="60" value="${p.gardes_souhaitees ?? ''}" placeholder="—"></td>
      <td class="c">${[2, 3, 4].map(n => `<label title="${n} créneaux de suite"><input type="checkbox" data-f="opt_bloc${n}" ${p['opt_bloc' + n] ? 'checked' : ''}>${n}</label>`).join(' ')}</td>
    </tr>`).join('');
    el.innerHTML = `
      ${pending ? `<div class="card warn"><b>${pending}</b> compte(s) en attente de validation : cochez « Actif » pour les valider.</div>` : ''}
      <div class="card"><h2>Médecins (${profiles.length})</h2>
        ${API.mode === 'demo'
          ? `<form id="addm" class="form-row"><label>Prénom <input name="prenom" required></label><label>Nom <input name="nom" required></label><label>E-mail <input name="email" type="email"></label><button class="primary">Ajouter</button></form>`
          : '<p class="muted">Les médecins créent eux-mêmes leur compte depuis la page de connexion (« Créer un compte médecin »). Il vous suffit ensuite de cocher « Actif » pour les valider.</p>'}
        <table class="list"><thead><tr><th>Nom</th><th>Prénom</th><th>E-mail</th><th>Actif</th><th title="Participe aux gardes">Gardes</th><th>Rôle</th><th title="Laisser vide pour utiliser la valeur de la période">Quota perso</th><th title="Maximum souhaité par le médecin (gardes supplémentaires)">Max souhaité</th><th>Enchaînements acceptés</th></tr></thead><tbody>${rows}</tbody></table>
      </div>`;
    const add = el.querySelector('#addm');
    if (add) add.onsubmit = e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(add));
      guard(async () => { await API.addProfile({ prenom: v.prenom.trim(), nom: v.nom.trim(), email: v.email.trim() }); viewMedecins(el); });
    };
    el.querySelectorAll('tr[data-id]').forEach(tr => {
      const id = tr.dataset.id;
      tr.querySelectorAll('[data-f]').forEach(inp => inp.onchange = () => {
        const f = inp.dataset.f;
        let val = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? (inp.value === '' ? null : parseInt(inp.value, 10)) : inp.value.trim();
        if (id === state.me.id && ((f === 'role' && val !== 'admin') || (f === 'actif' && !val)) &&
          !confirm('Attention : vous allez perdre vos droits d’administration. Continuer ?')) { inp.type === 'checkbox' ? inp.checked = !val : inp.value = 'admin'; return; }
        guard(async () => {
          await API.updateProfile(id, { [f]: val });
          if (id === state.me.id) { state.me[f] = val; if (f === 'role' || f === 'actif' || f === 'participe') return render(); }
          toast('Enregistré');
          if (f === 'actif') viewMedecins(el);
        });
      });
    });
  }

  const VIEWS = { indispos: viewIndispos, options: viewOptions, planning: viewPlanning,
    repartition: viewRepartition, periodes: viewPeriodes, medecins: viewMedecins };

  boot();
})();
