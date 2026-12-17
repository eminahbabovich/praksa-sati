(() => {
  const cfg = window.PRAKSA_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const show = (id, on = true) => $(id).classList.toggle('hidden', !on);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayKey = () => keyOf(new Date());
  const weekStartKey = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return keyOf(d); };
  const fmtDate = (k) => { if (!k) return '–'; const [y, m, d] = k.split('-'); return `${+d}.${+m}.${y}.`; };
  const num = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
  const fmtH = (n) => `${num(n)} h`;
  const sumH = (list) => list.reduce((s, e) => s + Number(e.hours), 0);
  const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : '');

  function setMsg(id, text, err = false) {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('err', err);
  }

  function parseHours(raw) {
    const s = raw.trim().replace(',', '.');
    let m = s.match(/^(\d{1,2}):(\d{1,2})$/);
    if (m) return Math.round((+m[1] + +m[2] / 60) * 100) / 100;
    m = s.match(/^(\d{1,2})(\.\d+)?\s*h?$/i);
    if (m) return Math.round(parseFloat(s) * 100) / 100;
    return NaN;
  }

  function niceError(err) {
    const t = (err && err.message) || '';
    if (/invalid login credentials/i.test(t)) return 'Pogrešan email ili lozinka.';
    if (/email not confirmed/i.test(t)) return 'Prvo potvrdi email (link ti je stigao u poruci).';
    if (/already registered|already been registered/i.test(t)) return 'Ovaj email već ima račun, prijavi se.';
    if (/password should be at least|weak password/i.test(t)) return 'Lozinka je preslaba, uzmi bar 6 znakova.';
    if (/rate limit|too many/i.test(t)) return 'Previše pokušaja, sačekaj par minuta.';
    if (/invalid.*email|unable to validate email/i.test(t)) return 'Email nije ispravan.';
    if (/failed to fetch|network/i.test(t)) return 'Nema veze sa serverom. Provjeri internet.';
    return t || 'Nešto nije uspjelo, probaj ponovo.';
  }

  // ---------- start ----------
  const configured = cfg.supabaseUrl && !/TVOJ/.test(cfg.supabaseUrl) && cfg.supabaseAnonKey && window.supabase;
  if (!configured) {
    show('loading', false);
    show('setup');
    return;
  }
  // link iz maila za novu lozinku
  let recovering = /type=recovery/.test(location.hash);
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  if (cfg.naziv) {
    $('appName').textContent = cfg.naziv;
    document.title = `${cfg.naziv} · sati`;
  }

  let me = null;
  let myEntries = [];
  let editingId = null;
  let armedDelete = null;
  let mentorData = [];
  let openDetail = null;

  async function fetchAll(makeQuery) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await makeQuery().range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  }

  function hideViews() {
    ['authView', 'resetView', 'studentView', 'mentorView'].forEach((v) => show(v, false));
  }

  async function route(session) {
    hideViews();
    if (!session) {
      me = null;
      recovering = false;
      show('who', false);
      show('loading', false);
      show('authView');
      return;
    }
    if (recovering) {
      show('loading', false);
      show('resetView');
      $('rPass').focus();
      return;
    }
    show('loading');
    const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).single();
    if (error || !data) {
      show('loading', false);
      show('authView');
      setMsg('authMsg', 'Profil nije pronađen. Ako si upravo pokrenuo schema.sql, registruj se ponovo.', true);
      await sb.auth.signOut();
      return;
    }
    me = data;
    $('whoName').textContent = me.full_name || me.email;
    show('who');
    try {
      if (me.role === 'mentor') await loadMentor();
      else await loadStudent();
    } catch (e) {
      alertBox(niceError(e));
    }
    show('loading', false);
  }

  function alertBox(text) {
    const el = $('loading');
    el.textContent = text;
    show('loading');
  }

  let currentUid;
  sb.auth.onAuthStateChange((event, session) => {
    const uid = session?.user?.id ?? null;
    if (event === 'PASSWORD_RECOVERY') {
      recovering = true;
      currentUid = uid;
      setTimeout(() => route(session), 0);
      return;
    }
    if (uid === currentUid) return;
    currentUid = uid;
    setTimeout(() => route(session), 0);
  });

  $('logout').addEventListener('click', async () => {
    await sb.auth.signOut();
  });

  // ---------- prijava / registracija ----------
  let mode = 'login';
  function setMode(m) {
    mode = m;
    $('tabLogin').classList.toggle('on', m === 'login');
    $('tabSignup').classList.toggle('on', m === 'signup');
    show('nameRow', m === 'signup');
    $('authBtn').textContent = m === 'login' ? 'Prijavi se' : 'Napravi račun';
    $('aPass').autocomplete = m === 'login' ? 'current-password' : 'new-password';
    setMsg('authMsg', '');
  }
  $('tabLogin').addEventListener('click', () => setMode('login'));
  $('tabSignup').addEventListener('click', () => setMode('signup'));

  $('authForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const email = $('aEmail').value.trim();
    const password = $('aPass').value;
    const name = $('aName').value.trim();
    if (!email || !password) return setMsg('authMsg', 'Upiši email i lozinku.', true);
    if (mode === 'signup' && !name) return setMsg('authMsg', 'Upiši ime i prezime, da mentor zna ko si.', true);
    if (password.length < 6) return setMsg('authMsg', 'Lozinka treba imati bar 6 znakova.', true);
    $('authBtn').disabled = true;
    setMsg('authMsg', mode === 'login' ? 'Prijavljujem…' : 'Pravim račun…');
    try {
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setMsg('authMsg', '');
      } else {
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name: name } } });
        if (error) throw error;
        if (!data.session) {
          setMode('login');
          setMsg('authMsg', 'Račun je napravljen. Poslali smo ti email, klikni link za potvrdu pa se prijavi.');
        }
      }
    } catch (e) {
      setMsg('authMsg', niceError(e), true);
    } finally {
      $('authBtn').disabled = false;
    }
  });

  $('forgot').addEventListener('click', async () => {
    const email = $('aEmail').value.trim();
    if (!email) return setMsg('authMsg', 'Upiši email iznad pa klikni ponovo.', true);
    setMsg('authMsg', 'Šaljem…');
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) return setMsg('authMsg', niceError(error), true);
    setMsg('authMsg', 'Ako taj email ima račun, stigao ti je link za novu lozinku.');
  });

  $('resetForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const password = $('rPass').value;
    if (password.length < 6) return setMsg('resetMsg', 'Lozinka treba imati bar 6 znakova.', true);
    $('resetBtn').disabled = true;
    const { error } = await sb.auth.updateUser({ password });
    $('resetBtn').disabled = false;
    if (error) return setMsg('resetMsg', niceError(error), true);
    recovering = false;
    $('rPass').value = '';
    const { data } = await sb.auth.getSession();
    route(data.session);
  });

  // ---------- student ----------
  async function loadStudent() {
    $('pName').value = me.full_name || '';
    $('pProject').value = me.project_name || '';
    $('pRepo').value = me.repo_url || '';
    if (!$('eDate').value) $('eDate').value = todayKey();
    myEntries = await fetchAll(() =>
      sb.from('entries').select('*').eq('user_id', me.id)
        .order('work_date', { ascending: false }).order('id', { ascending: false }));
    renderStudent();
    show('studentView');
  }

  function renderStudent() {
    const ws = weekStartKey();
    $('sTotal').textContent = fmtH(sumH(myEntries));
    $('sWeek').textContent = fmtH(sumH(myEntries.filter((e) => e.work_date >= ws)));
    $('sDays').textContent = new Set(myEntries.map((e) => e.work_date)).size;
    show('myEmpty', myEntries.length === 0);
    $('myRows').innerHTML = myEntries.map((e) => `
      <tr>
        <td data-l="Datum">${fmtDate(e.work_date)}</td>
        <td data-l="Sati" class="num">${fmtH(Number(e.hours))}</td>
        <td data-l="Opis">${e.description ? esc(e.description) : '<span class="muted">bez opisa</span>'}</td>
        <td><div class="row-btns">
          <button class="small ghost" data-edit="${e.id}">Uredi</button>
          <button class="small ghost ${armedDelete === e.id ? 'danger' : ''}" data-del="${e.id}">${armedDelete === e.id ? 'Sigurno?' : 'Obriši'}</button>
        </div></td>
      </tr>`).join('');
  }

  $('profForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    let repo = $('pRepo').value.trim();
    if (repo && !/^https?:\/\//i.test(repo)) repo = 'https://' + repo;
    repo = repo.replace(/^http:\/\//i, 'https://');
    if (repo && !/^https:\/\/[^\s/]+\.[^\s]+/i.test(repo)) return setMsg('profMsg', 'Link na repo ne izgleda ispravno.', true);
    const upd = { full_name: $('pName').value.trim(), project_name: $('pProject').value.trim(), repo_url: repo };
    setMsg('profMsg', 'Čuvam…');
    const { data, error } = await sb.from('profiles').update(upd).eq('id', me.id).select().single();
    if (error) return setMsg('profMsg', niceError(error), true);
    me = data;
    $('pRepo').value = me.repo_url;
    $('whoName').textContent = me.full_name || me.email;
    setMsg('profMsg', 'Sačuvano.');
  });

  function resetEntryForm() {
    editingId = null;
    $('entryTitle').textContent = 'Dodaj sate';
    $('entryBtn').textContent = 'Dodaj';
    show('entryCancel', false);
    $('eHours').value = '';
    $('eDesc').value = '';
  }
  $('entryCancel').addEventListener('click', () => { resetEntryForm(); setMsg('entryMsg', ''); });

  $('entryForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const work_date = $('eDate').value;
    const hours = parseHours($('eHours').value);
    const description = $('eDesc').value.trim();
    if (!work_date) return setMsg('entryMsg', 'Izaberi datum.', true);
    if (!(hours > 0 && hours <= 24)) return setMsg('entryMsg', 'Sati trebaju biti između 0 i 24, npr. 2,5 ili 2:30.', true);
    $('entryBtn').disabled = true;
    try {
      if (editingId) {
        const { data, error } = await sb.from('entries').update({ work_date, hours, description }).eq('id', editingId).select().single();
        if (error) throw error;
        myEntries = myEntries.map((e) => (e.id === data.id ? data : e));
        setMsg('entryMsg', 'Izmjena sačuvana.');
      } else {
        const { data, error } = await sb.from('entries').insert({ work_date, hours, description }).select().single();
        if (error) throw error;
        myEntries.push(data);
        setMsg('entryMsg', `Dodano: ${fmtH(hours)} za ${fmtDate(work_date)}`);
      }
      myEntries.sort((a, b) => (b.work_date > a.work_date ? 1 : b.work_date < a.work_date ? -1 : b.id - a.id));
      resetEntryForm();
      renderStudent();
    } catch (e) {
      setMsg('entryMsg', niceError(e), true);
    } finally {
      $('entryBtn').disabled = false;
    }
  });

  $('myRows').addEventListener('click', async (ev) => {
    const editBtn = ev.target.closest('[data-edit]');
    const delBtn = ev.target.closest('[data-del]');
    if (editBtn) {
      const e = myEntries.find((x) => String(x.id) === editBtn.dataset.edit);
      if (!e) return;
      editingId = e.id;
      $('eDate').value = e.work_date;
      $('eHours').value = num(Number(e.hours));
      $('eDesc').value = e.description || '';
      $('entryTitle').textContent = 'Uredi unos';
      $('entryBtn').textContent = 'Sačuvaj izmjenu';
      show('entryCancel');
      setMsg('entryMsg', '');
      $('entryForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('eHours').focus({ preventScroll: true });
    }
    if (delBtn) {
      const id = Number(delBtn.dataset.del);
      if (armedDelete !== id) { armedDelete = id; renderStudent(); return; }
      armedDelete = null;
      const { error } = await sb.from('entries').delete().eq('id', id);
      if (error) return setMsg('entryMsg', niceError(error), true);
      myEntries = myEntries.filter((e) => e.id !== id);
      if (editingId === id) resetEntryForm();
      renderStudent();
      setMsg('entryMsg', 'Unos obrisan.');
    }
  });

  // ---------- mentor ----------
  async function loadMentor() {
    const [profiles, entries] = await Promise.all([
      fetchAll(() => sb.from('profiles').select('*').eq('role', 'student').order('full_name')),
      fetchAll(() => sb.from('entries').select('*').order('work_date', { ascending: false }).order('id', { ascending: false })),
    ]);
    mentorData = profiles.map((p) => ({ p, entries: entries.filter((e) => e.user_id === p.id) }));
    renderMentor();
    show('mentorView');
  }

  function renderMentor() {
    const ws = weekStartKey();
    const all = mentorData.flatMap((s) => s.entries);
    $('mCount').textContent = mentorData.length;
    $('mTotal').textContent = fmtH(sumH(all));
    $('mWeek').textContent = fmtH(sumH(all.filter((e) => e.work_date >= ws)));
    show('mEmpty', mentorData.length === 0);
    $('mRows').innerHTML = mentorData.map((s) => {
      const { p, entries } = s;
      const repo = safeUrl(p.repo_url);
      const isOpen = openDetail === p.id;
      const row = `
        <tr>
          <td data-l="Student"><div class="student-name">${esc(p.full_name || '(bez imena)')}</div><div class="student-mail">${esc(p.email)}</div></td>
          <td data-l="Projekat">${p.project_name ? esc(p.project_name) : '<span class="muted">nije upisan</span>'}</td>
          <td data-l="Repo">${repo ? `<a href="${esc(repo)}" target="_blank" rel="noopener noreferrer">${esc(repo.replace(/^https:\/\/(www\.)?/i, ''))}</a>` : '<span class="muted">nema</span>'}</td>
          <td data-l="Ukupno" class="num">${fmtH(sumH(entries))}</td>
          <td data-l="Ova sedmica" class="num">${fmtH(sumH(entries.filter((e) => e.work_date >= ws)))}</td>
          <td data-l="Zadnji unos">${entries.length ? fmtDate(entries[0].work_date) : '<span class="muted">–</span>'}</td>
          <td><div class="row-btns"><button class="small ghost" data-open="${esc(p.id)}">${isOpen ? 'Sakrij' : 'Detalji'}</button></div></td>
        </tr>`;
      if (!isOpen) return row;
      const list = entries.length
        ? `<table class="stack"><thead><tr><th>Datum</th><th class="num">Sati</th><th>Opis</th></tr></thead><tbody>${entries.map((e) => `
            <tr><td data-l="Datum">${fmtDate(e.work_date)}</td><td data-l="Sati" class="num">${fmtH(Number(e.hours))}</td><td data-l="Opis">${esc(e.description) || '<span class="muted">bez opisa</span>'}</td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Još nema unosa.</p>';
      return row + `
        <tr class="detail"><td colspan="7">
          <div class="detail-head"><strong>Unosi: ${esc(p.full_name || p.email)}</strong>
            <button class="small" data-pdf="${esc(p.id)}">PDF za ovog studenta</button></div>
          ${list}
        </td></tr>`;
    }).join('');
  }

  $('mRows').addEventListener('click', (ev) => {
    const openBtn = ev.target.closest('[data-open]');
    const pdfBtn = ev.target.closest('[data-pdf]');
    if (openBtn) {
      openDetail = openDetail === openBtn.dataset.open ? null : openBtn.dataset.open;
      renderMentor();
    }
    if (pdfBtn) {
      const s = mentorData.find((x) => x.p.id === pdfBtn.dataset.pdf);
      if (s) printReport([s], s.p.full_name || s.p.email);
    }
  });

  $('pdfAll').addEventListener('click', () => printReport(mentorData, null));

  // ---------- PDF (preko print dijaloga: "Sačuvaj kao PDF") ----------
  function printReport(students, label) {
    const naziv = cfg.naziv || 'Praksa';
    const date = fmtDate(todayKey());
    const section = (s, pageBreak) => {
      const { p } = s;
      const rows = [...s.entries].sort((a, b) => (a.work_date > b.work_date ? 1 : a.work_date < b.work_date ? -1 : a.id - b.id));
      const repo = safeUrl(p.repo_url);
      return `
        <div class="${pageBreak ? 'pb' : ''}">
          <h2>${esc(p.full_name || p.email)}</h2>
          <p class="meta">${esc(p.email)}${p.project_name ? ' · Projekat: ' + esc(p.project_name) : ''}${repo ? ' · Repo: ' + esc(repo) : ''}</p>
          <table>
            <thead><tr><th style="width:18%">Datum</th><th class="num" style="width:12%">Sati</th><th>Opis</th></tr></thead>
            <tbody>
              ${rows.map((e) => `<tr><td>${fmtDate(e.work_date)}</td><td class="num">${num(Number(e.hours))}</td><td>${esc(e.description)}</td></tr>`).join('') || '<tr><td colspan="3">Nema unosa.</td></tr>'}
              <tr class="sum"><td>Ukupno</td><td class="num">${num(sumH(rows))}</td><td>${new Set(rows.map((e) => e.work_date)).size} radnih dana</td></tr>
            </tbody>
          </table>
        </div>`;
    };
    let html = `<h1>Evidencija sati · ${esc(naziv)}</h1><p class="meta">Izvezeno ${date}${label ? ' · ' + esc(label) : ''}</p>`;
    if (students.length > 1) {
      const total = sumH(students.flatMap((s) => s.entries));
      html += `
        <table>
          <thead><tr><th>Student</th><th>Projekat</th><th>Repo</th><th class="num">Sati</th></tr></thead>
          <tbody>
            ${students.map((s) => `<tr><td>${esc(s.p.full_name || s.p.email)}</td><td>${esc(s.p.project_name)}</td><td>${esc(safeUrl(s.p.repo_url))}</td><td class="num">${num(sumH(s.entries))}</td></tr>`).join('')}
            <tr class="sum"><td>Ukupno</td><td></td><td></td><td class="num">${num(total)}</td></tr>
          </tbody>
        </table>`;
      html += students.map((s) => section(s, true)).join('');
    } else if (students.length === 1) {
      html += section(students[0], false);
    } else {
      html += '<p>Nema studenata.</p>';
    }
    $('print').innerHTML = html;
    const oldTitle = document.title;
    const slug = (label || 'svi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'dj').replace(/Đ/g, 'Dj').replace(/[^A-Za-z0-9]+/g, '-');
    document.title = `Sati-${slug}-${todayKey()}`;
    window.addEventListener('afterprint', () => { document.title = oldTitle; }, { once: true });
    window.print();
  }
})();
