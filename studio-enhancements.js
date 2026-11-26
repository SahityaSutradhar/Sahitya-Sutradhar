/* Sahitya-Sutradhar integrated website feature pack. Requires app.js + the additive SQL migration. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const client = () => window.supabaseClient || null;
  const bridge = () => window.SutradharBridge || null;
  const esc = (value = '') => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const fmt = (value) => Number(value || 0).toLocaleString('hi-IN');
  const dateFmt = (value) => value ? new Date(value).toLocaleString('hi-IN', {dateStyle:'medium', timeStyle:'short'}) : '—';
  const notify = (message) => { if (bridge()?.toast) bridge().toast(message); else window.alert(message); };
  const empty = (message) => `<div class="studio-empty">${esc(message)}</div>`;
  let signedInUser = null;
  let isAdmin = false;
  let worksCache = [];
  let collectionsCache = [];

  async function currentUser() {
    const api = client();
    if (!api) throw new Error('Supabase कनेक्शन उपलब्ध नहीं है।');
    const {data, error} = await api.auth.getUser();
    if (error) throw error;
    signedInUser = data?.user || null;
    return signedInUser;
  }

  function status(message, isError = false) {
    const node = $('studioStatus');
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('is-error', !!isError);
  }

  function valuesFromEditor() {
    const title = $('storyTitle')?.value.trim() || '';
    const content = $('storyBody')?.value.trim() || '';
    const mainForm = $('formType')?.value || '';
    const subtype = $('formSubType')?.value || '';
    const categories = [...document.querySelectorAll('#formCategories input:checked')].map(x => x.value);
    const language = $('storyLanguage')?.value || 'hi';
    return {title, content, mainForm, subtype, categories, language};
  }

  function workType(mainForm, subtype) {
    if (mainForm === 'पद्य') return 'poem';
    const mapping = {कहानी:'story', लघुकथा:'story', उपन्यास:'novel', लेख:'article', निबंध:'essay'};
    return mapping[subtype] || 'other';
  }

  function formatEditorPreview(source) {
    // Keep the preview inert: do not interpret author text as HTML.
    return esc(source).replace(/\r\n?/g, '\n');
  }

  function openPreview() {
    const {title, content, mainForm, subtype, categories, language} = valuesFromEditor();
    if (!title && !content) return notify('पूर्वावलोकन के लिए पहले शीर्षक या सामग्री लिखें।');
    $('previewWorkTitle').textContent = title || 'शीर्षक रहित रचना';
    $('previewWorkMeta').textContent = [mainForm, subtype, language.toUpperCase(), ...categories].filter(Boolean).join(' · ');
    $('previewWorkBody').textContent = content;
    const dialog = $('workPreviewDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  async function captureRevision(workId) {
    const api = client();
    if (!api || !workId) return;
    const user = signedInUser || await currentUser();
    if (!user) return;
    const {data:work, error} = await api.from('works')
      .select('id,author_id,title,content,work_type,main_form,subtype,content_language,cover_url,series_id,part_number,series_title,status')
      .eq('id', workId).eq('author_id', user.id).maybeSingle();
    if (error) throw error;
    if (!work) return;
    const snapshot = {
      title:work.title, content:work.content, work_type:work.work_type, main_form:work.main_form,
      subtype:work.subtype, content_language:work.content_language, cover_url:work.cover_url,
      series_id:work.series_id, part_number:work.part_number, series_title:work.series_title
    };
    const last = await api.from('sutradhar_work_versions').select('snapshot')
      .eq('work_id', workId).order('created_at', {ascending:false}).limit(1).maybeSingle();
    if (!last.error && last.data?.snapshot && JSON.stringify(last.data.snapshot) === JSON.stringify(snapshot)) return;
    const result = await api.from('sutradhar_work_versions').insert({work_id:workId, author_id:user.id, snapshot});
    if (result.error) throw result.error;
  }

  async function loadStudio() {
    const api = client();
    if (!api) return status('Supabase कनेक्शन उपलब्ध नहीं है।', true);
    try {
      const user = await currentUser();
      if (!user) {
        isAdmin = false; worksCache = []; collectionsCache = [];
        status('लेखक केंद्र देखने के लिए लॉगिन करें।');
        $('studioStats').innerHTML = empty('लॉगिन करने के बाद आपके आँकड़े यहाँ दिखाई देंगे।');
        $('studioWorksList').innerHTML = empty('लॉगिन करने के बाद आपकी रचनाएँ दिखाई देंगी।');
        $('studioSeriesList').innerHTML = empty('लॉगिन करने के बाद आपके धारावाहिक दिखाई देंगे।');
        $('studioChallenges').innerHTML = empty('लेखन चुनौतियाँ देखने के लिए लॉगिन करें।');
        $('studioVersionList').innerHTML = empty('संस्करण इतिहास देखने के लिए लॉगिन करें।');
        $('studioScheduledList').innerHTML = empty('निर्धारित प्रकाशन देखने के लिए लॉगिन करें।');
        $('studioModerationPanel')?.classList.add('hidden');
        $('studioChallengeForm')?.classList.add('hidden');
        if ($('studioReportsList')) $('studioReportsList').innerHTML = empty('एडमिन लॉगिन आवश्यक है।');
        return;
      }
      status('आपकी रचनाएँ और सहभागिता के आँकड़े लोड हो रहे हैं…');
      const [worksResult, seriesResult, adminResult, followResult] = await Promise.all([
        api.from('works').select('id,title,content,status,created_at,series_id,part_number,series_title,content_language').eq('author_id', user.id).order('created_at', {ascending:false}),
        api.from('work_series').select('id,title,description,status,created_at').eq('author_id', user.id).order('created_at', {ascending:false}),
        api.rpc('is_sutradhar_admin'),
        api.from('author_follows').select('follower_id', {count:'exact', head:true}).eq('author_id', user.id)
      ]);
      if (worksResult.error) throw worksResult.error;
      if (seriesResult.error) console.warn('धारावाहिक सूची उपलब्ध नहीं:', seriesResult.error);
      worksCache = worksResult.data || [];
      const published = worksCache.filter(w => w.status === 'published');
      const drafts = worksCache.filter(w => w.status === 'draft');
      const ids = published.map(w => w.id);
      isAdmin = adminResult?.data === true;
      const [readsResult, likesResult, reviewsResult, ratingsResult] = ids.length ? await Promise.all([
        api.from('work_reads').select('work_id,words_count').in('work_id', ids),
        api.from('work_likes').select('work_id').in('work_id', ids),
        api.from('reviews').select('work_id').in('work_id', ids),
        api.from('ratings').select('work_id,rating').in('work_id', ids)
      ]) : [{data:[],error:null},{data:[],error:null},{data:[],error:null},{data:[],error:null}];
      const metricErrors = [readsResult, likesResult, reviewsResult, ratingsResult, followResult].filter(result => result?.error);
      metricErrors.forEach(result => console.warn('लेखक आँकड़े का कोई स्रोत उपलब्ध नहीं:', result.error));
      const reads = readsResult.data || [], likes = likesResult.data || [], reviews = reviewsResult.data || [], ratings = ratingsResult.data || [];
      const totalReadRecords = reads.length;
      const totalWords = reads.reduce((sum, row) => sum + Math.max(0, Number(row.words_count || 0)), 0);
      const sumRating = ratings.reduce((sum, row) => sum + Number(row.rating || 0), 0);
      const avgRating = ratings.length ? (sumRating / ratings.length).toFixed(1) : '—';
      const seriesCount = (seriesResult.data || []).length;
      $('studioStats').innerHTML = [
        ['प्रकाशित रचनाएँ', published.length], ['निजी ड्राफ्ट', drafts.length], ['धारावाहिक', seriesCount],
        ['पठन रिकॉर्ड', totalReadRecords], ['पढ़े गए शब्द', totalWords], ['पसंद', likes.length],
        ['समीक्षाएँ', reviews.length], ['औसत रेटिंग', avgRating], ['अनुयायी', followResult.count || 0]
      ].map(([label, value]) => `<article class="studio-stat"><strong>${esc(fmtOrText(value))}</strong><span>${esc(label)}</span></article>`).join('');
      renderWorkAnalytics(published, reads, likes, reviews, ratings, drafts);
      renderSeriesManager(seriesResult.data || [], worksCache);
      if (isAdmin) {
        $('studioModerationPanel')?.classList.remove('hidden');
        $('studioChallengeForm')?.classList.remove('hidden');
        await loadModeration();
      } else {
        $('studioModerationPanel')?.classList.add('hidden');
        $('studioChallengeForm')?.classList.add('hidden');
      }
      await Promise.all([loadChallenges(), loadScheduledPublications()]);
      status(metricErrors.length ? 'लेखक केंद्र खुल गया है, लेकिन कुछ आँकड़े डेटाबेस अनुमति या उपलब्ध रिकॉर्ड के कारण अधूरे हो सकते हैं।' : 'लेखक केंद्र अपडेट है। आँकड़े उपलब्ध Supabase रिकॉर्ड से तैयार किए गए हैं।', metricErrors.length > 0);
    } catch (error) {
      console.error('लेखक केंद्र लोड नहीं हुआ:', error);
      status(`लेखक केंद्र पूरी तरह लोड नहीं हुआ: ${error.message || error}. नई सुविधाओं के लिए दिए गए SQL migration को एक बार चलाएँ।`, true);
    }
  }

  function fmtOrText(value) { return typeof value === 'number' ? fmt(value) : String(value); }

  function renderWorkAnalytics(published, reads, likes, reviews, ratings, drafts = []) {
    const root = $('studioWorksList');
    if (!root) return;
    const publishedMarkup = published.map(work => {
      const workReads = reads.filter(row => row.work_id === work.id);
      const workLikes = likes.filter(row => row.work_id === work.id).length;
      const workReviews = reviews.filter(row => row.work_id === work.id).length;
      const workRatings = ratings.filter(row => row.work_id === work.id);
      const avg = workRatings.length ? (workRatings.reduce((n, x) => n + Number(x.rating || 0), 0) / workRatings.length).toFixed(1) : '—';
      return `<article class="studio-work-card">
        <div class="studio-card-top"><div><div class="studio-card-title">${esc(work.title || 'शीर्षक रहित रचना')}</div><div class="studio-card-meta"><span>${work.series_id ? `${esc(work.series_title || 'धारावाहिक')} · भाग ${fmt(work.part_number || 1)}` : 'स्वतंत्र रचना'}</span><span>${dateFmt(work.created_at)}</span></div></div><span class="studio-badge">प्रकाशित</span></div>
        <div class="studio-metric-strip"><span class="studio-metric">पठन रिकॉर्ड ${fmt(workReads.length)}</span><span class="studio-metric">पढ़े शब्द ${fmt(workReads.reduce((n,x)=>n+Number(x.words_count||0),0))}</span><span class="studio-metric">पसंद ${fmt(workLikes)}</span><span class="studio-metric">समीक्षा ${fmt(workReviews)}</span><span class="studio-metric">★ ${esc(avg)}</span></div>
        <div class="studio-card-actions"><button type="button" class="secondary-button" data-studio-edit="${esc(work.id)}">संपादित करें</button><button type="button" class="secondary-button" data-studio-versions="${esc(work.id)}">संस्करण इतिहास</button></div>
      </article>`;
    }).join('');
    const draftsMarkup = drafts.map(work => `<article class="studio-work-card"><div class="studio-card-top"><div><div class="studio-card-title">${esc(work.title || 'शीर्षक रहित ड्राफ्ट')}</div><div class="studio-card-meta"><span>निजी ड्राफ्ट</span><span>${dateFmt(work.created_at)}</span></div></div><span class="studio-badge">केवल आपके लिए</span></div><div class="studio-card-actions"><button type="button" class="secondary-button" data-studio-edit="${esc(work.id)}">ड्राफ्ट संपादित करें</button><button type="button" class="danger-button" data-studio-delete-draft="${esc(work.id)}">ड्राफ्ट हटाएँ</button></div></article>`).join('');
    root.innerHTML = (publishedMarkup || '') + (draftsMarkup || '') || empty('अभी कोई रचना या ड्राफ्ट नहीं है।');
  }

  function renderSeriesManager(seriesRows, worksRows) {
    const root = $('studioSeriesList');
    if (!root) return;
    if (!seriesRows.length) { root.innerHTML = empty('अभी कोई धारावाहिक नहीं है। नई रचना लिखते समय “नई धारावाहिक रचना” चुनें।'); return; }
    root.innerHTML = seriesRows.map(series => {
      const parts = worksRows.filter(w => w.series_id === series.id).sort((a,b) => Number(a.part_number||1) - Number(b.part_number||1));
      return `<article class="studio-series-card">
        <div class="studio-card-top"><div><div class="studio-card-title">${esc(series.title)}</div><div class="studio-card-meta"><span>${fmt(parts.length)} प्रकाशित/ड्राफ्ट भाग</span><span>${series.status === 'completed' ? 'पूर्ण' : 'क्रमशः जारी'}</span></div></div><span class="studio-badge">${series.status === 'completed' ? 'पूर्ण' : 'जारी'}</span></div>
        ${series.description ? `<p class="studio-inline-note">${esc(series.description)}</p>` : ''}
        <ol class="studio-part-list">${parts.map((part, index) => `<li class="studio-part-row"><span><strong>भाग ${fmt(part.part_number||index+1)}:</strong> ${esc(part.title)} <small class="studio-inline-note">${part.status==='draft'?'· निजी ड्राफ्ट':''}</small></span><span class="studio-part-controls"><button type="button" data-series-move="up" data-series-id="${esc(series.id)}" data-work-id="${esc(part.id)}" aria-label="भाग ऊपर करें" ${index===0?'disabled':''}>↑</button><button type="button" data-series-move="down" data-series-id="${esc(series.id)}" data-work-id="${esc(part.id)}" aria-label="भाग नीचे करें" ${index===parts.length-1?'disabled':''}>↓</button></span></li>`).join('')}</ol>
      </article>`;
    }).join('');
  }

  async function moveSeriesPart(seriesId, workId, direction) {
    const api = client(); const user = await currentUser();
    if (!user) return notify('भागों का क्रम बदलने के लिए लॉगिन करें।');
    const {data:rows,error} = await api.from('works').select('id,part_number').eq('author_id',user.id).eq('series_id',seriesId).order('part_number',{ascending:true});
    if (error) return notify(`भाग लोड नहीं हुए: ${error.message}`);
    const ordered = rows || []; const index = ordered.findIndex(x => x.id === workId); const next = index + (direction === 'up' ? -1 : 1);
    if (index < 0 || next < 0 || next >= ordered.length) return;
    [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
    const {error: reorderError} = await api.rpc('sutradhar_reorder_series_parts', {
      p_series_id: seriesId,
      p_work_ids: ordered.map(row => row.id)
    });
    if (reorderError) return notify(`भागों का क्रम नहीं बदला जा सका: ${reorderError.message}. एकीकृत SQL migration लागू है या नहीं, जाँचें।`);
    notify('धारावाहिक के भागों का क्रम बदल दिया गया।');
    await loadStudio();
    await bridge()?.refreshWorks?.();
  }

  async function showVersions(workId) {
    const api = client(); const root = $('studioVersionList');
    root.innerHTML = '<p class="muted">संस्करण इतिहास लोड हो रहा है…</p>';
    const {data,error} = await api.from('sutradhar_work_versions').select('id,snapshot,created_at').eq('work_id',workId).order('created_at',{ascending:false}).limit(20);
    if (error) { root.innerHTML = empty(`संस्करण इतिहास उपलब्ध नहीं: ${error.message}. SQL migration चलाएँ।`); return; }
    if (!data?.length) { root.innerHTML = empty('इस रचना का कोई पुराना संस्करण सुरक्षित नहीं है। आगे के संपादन से इतिहास बनेगा।'); return; }
    root.innerHTML = data.map(row => `<article class="studio-version-card"><div class="studio-card-top"><strong>${esc(row.snapshot?.title || 'पुराना संस्करण')}</strong><span class="studio-badge">${dateFmt(row.created_at)}</span></div><details><summary>पुरानी सामग्री देखें</summary><pre>${esc(row.snapshot?.content || '')}</pre></details><div class="studio-card-actions"><button type="button" class="secondary-button" data-version-restore="${esc(row.id)}" data-version-work="${esc(workId)}">इस संस्करण को वापस लाएँ</button></div></article>`).join('');
    root.scrollIntoView({behavior:'smooth',block:'nearest'});
  }

  async function restoreVersion(versionId, workId) {
    const api = client(); const user = await currentUser();
    if (!user || !confirm('क्या इस पुराने संस्करण को वर्तमान रचना के स्थान पर रखना चाहते हैं? वर्तमान सामग्री पहले इतिहास में सुरक्षित होगी।')) return;
    const [{data:version,error:versionError},{data:work,error:workError}] = await Promise.all([
      api.from('sutradhar_work_versions').select('snapshot').eq('id',versionId).maybeSingle(),
      api.from('works').select('id,author_id,title,content,work_type,main_form,subtype,content_language,cover_url,series_id,part_number,series_title,status').eq('id',workId).eq('author_id',user.id).maybeSingle()
    ]);
    if (versionError || workError || !version || !work) return notify('पुराना संस्करण उपलब्ध नहीं है या अनुमति नहीं मिली।');
    try {
      await captureRevision(workId);
      const s = version.snapshot || {};
      const payload = {title:s.title,content:s.content,work_type:s.work_type,main_form:s.main_form,subtype:s.subtype,content_language:s.content_language,cover_url:s.cover_url,series_id:s.series_id,part_number:s.part_number,series_title:s.series_title,updated_at:new Date().toISOString()};
      const {error} = await api.from('works').update(payload).eq('id',workId).eq('author_id',user.id);
      if (error) throw error;
      notify('पुराना संस्करण पुनर्स्थापित हो गया।');
      await Promise.all([loadStudio(), bridge()?.refreshWorks?.()]);
    } catch (error) { notify(`संस्करण वापस नहीं आया: ${error.message || error}`); }
  }

  async function deleteDraft(workId) {
    const api = client(); const user = await currentUser();
    if (!user || !confirm('क्या इस निजी ड्राफ्ट को स्थायी रूप से हटाना चाहते हैं?')) return;
    const {error} = await api.from('works').delete().eq('id',workId).eq('author_id',user.id).eq('status','draft');
    if (error) return notify(`ड्राफ्ट नहीं हटाया जा सका: ${error.message}`);
    notify('निजी ड्राफ्ट हटा दिया गया।');
    await Promise.all([loadStudio(), bridge()?.refreshWorks?.()]);
  }


  let offlineDbPromise = null;
  function offlineDb() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (offlineDbPromise) return offlineDbPromise;
    offlineDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('sutradhar-offline-library', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('works')) db.createObjectStore('works', {keyPath:'id'});
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB उपलब्ध नहीं है।'));
    });
    return offlineDbPromise;
  }

  async function cachePublishedWorks(rows) {
    const db = await offlineDb(); if (!db) return;
    const publishedRows = (rows || []).filter(x => x.status === 'published').sort((a,b) => Number(b.created||0)-Number(a.created||0));
    const chosen = publishedRows.slice(0, 220).filter(x => String(x.body||'').length <= 600000);
    await new Promise((resolve, reject) => {
      const tx = db.transaction('works','readwrite'); const store=tx.objectStore('works');
      store.clear();
      chosen.forEach(work => store.put(work));
      tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error||new Error('ऑफ़लाइन रचना सुरक्षित नहीं हुई।'));
    });
  }

  async function getOfflineWorks() {
    const db=await offlineDb(); if(!db)return [];
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('works','readonly'); const req=tx.objectStore('works').getAll();
      req.onsuccess=()=>resolve((req.result||[]).sort((a,b)=>Number(b.created||0)-Number(a.created||0)));
      req.onerror=()=>reject(req.error||new Error('ऑफ़लाइन रचनाएँ नहीं खुलीं।'));
    });
  }

  async function syncBookmark(workId, add) {
    const api=client(); if(!api||!workId)return;
    try {
      const user=await currentUser(); if(!user)return;
      if(add){
        const found=await api.from('sutradhar_reader_bookmarks').select('work_id').eq('user_id',user.id).eq('work_id',workId).maybeSingle();
        if(found.error)throw found.error;
        if(!found.data){const {error}=await api.from('sutradhar_reader_bookmarks').insert({user_id:user.id,work_id:workId});if(error)throw error;}
      } else {
        const {error}=await api.from('sutradhar_reader_bookmarks').delete().eq('user_id',user.id).eq('work_id',workId);
        if(error)throw error;
      }
    } catch(error) {
      console.warn('बुकमार्क क्लाउड में सिंक नहीं हुआ:',error);
      notify(`बुकमार्क इस डिवाइस पर सुरक्षित है; क्लाउड सिंक नहीं हुआ: ${error.message||error}`);
    }
  }

  async function loadCloudBookmarks(user) {
    const api=client(); if(!api||!user)return;
    const profile=bridge()?.state?.profile; if(!profile)return;
    try {
      const {data,error}=await api.from('sutradhar_reader_bookmarks').select('work_id').eq('user_id',user.id);
      if(error)throw error;
      const cloudIds=(data||[]).map(x=>String(x.work_id));
      const marker=`sutradhar.bookmarks.migrated.${user.id}`;
      if (!localStorage.getItem(marker)) {
        const localIds=(profile.bookmarks||[]).map(String);
        const missingLocal=localIds.filter(id=>!cloudIds.includes(id));
        for(const id of missingLocal){
          const {data:work}=await api.from('works').select('id').eq('id',id).eq('status','published').maybeSingle();
          if(work){const {error:insertError}=await api.from('sutradhar_reader_bookmarks').insert({user_id:user.id,work_id:id});if(insertError&&insertError.code!=='23505')console.warn(insertError);}
        }
        localStorage.setItem(marker,'1');
      }
      const refreshed=await api.from('sutradhar_reader_bookmarks').select('work_id').eq('user_id',user.id);
      if(refreshed.error)throw refreshed.error;
      profile.bookmarks=(refreshed.data||[]).map(x=>String(x.work_id));
      bridge()?.saveState?.(); bridge()?.renderLibrary?.();
    } catch(error) {
      console.warn('क्लाउड बुकमार्क उपलब्ध नहीं:',error);
      const panel=$('collectionsPanel');
      if(panel){let note=panel.querySelector('.bookmark-sync-note');if(!note){note=document.createElement('p');note.className='studio-inline-note bookmark-sync-note';panel.prepend(note);}note.textContent='बुकमार्क इस डिवाइस पर उपलब्ध हैं; क्लाउड बुकमार्क सिंक के लिए एकीकृत SQL migration चलाएँ।';}
    }
  }

  async function loadCollections() {
    const api = client(); const root = $('readingCollectionsList');
    if (!api || !root) return;
    try {
      const user = await currentUser();
      if (!user) { collectionsCache = []; root.innerHTML = empty('अपने निजी संग्रह बनाने के लिए लॉगिन करें।'); return; }
      await loadCloudBookmarks(user);
      const {data:collections,error} = await api.from('sutradhar_reading_collections').select('id,name,description,created_at').eq('user_id',user.id).order('created_at',{ascending:false});
      if (error) throw error;
      collectionsCache = collections || [];
      if (!collectionsCache.length) { root.innerHTML = empty('अभी कोई संग्रह नहीं है। उदाहरण: “मेरी प्रिय कविताएँ”, “अध्ययन के लिए”।'); return; }
      const collectionIds = collectionsCache.map(x=>x.id);
      const {data:items,error:itemError} = await api.from('sutradhar_reading_collection_items').select('id,collection_id,work_id,sort_order').in('collection_id',collectionIds).order('sort_order',{ascending:true});
      if (itemError) throw itemError;
      const workIds = [...new Set((items||[]).map(x=>x.work_id))];
      const {data:works,error:worksError} = workIds.length ? await api.from('works').select('id,title,status').in('id',workIds) : {data:[],error:null};
      if (worksError) throw worksError;
      root.innerHTML = collectionsCache.map(collection => {
        const linked = (items||[]).filter(x=>x.collection_id===collection.id);
        const options = (bridge()?.state?.stories||[]).filter(w=>w.status==='published').map(w=>`<option value="${esc(w.id)}">${esc(w.title)}</option>`).join('');
        return `<article class="reading-collection-card"><div class="studio-card-top"><strong>${esc(collection.name)}</strong><span class="studio-badge">${fmt(linked.length)} रचनाएँ</span></div>${collection.description?`<p class="studio-inline-note">${esc(collection.description)}</p>`:''}<div class="collection-item-list">${linked.map(item=>{const work=(works||[]).find(w=>w.id===item.work_id);return `<div class="collection-item-row"><span>${esc(work?.title||'रचना उपलब्ध नहीं')}</span><button type="button" class="text-button" data-collection-remove="${esc(item.id)}" aria-label="संग्रह से हटाएँ">हटाएँ</button></div>`}).join('')||'<p class="studio-inline-note">इस संग्रह में अभी कोई रचना नहीं है।</p>'}</div><div class="studio-card-actions"><select class="studio-entry-select" data-collection-select="${esc(collection.id)}"><option value="">रचना चुनें…</option>${options}</select><button type="button" class="secondary-button" data-collection-add="${esc(collection.id)}">जोड़ें</button><button type="button" class="danger-button" data-collection-delete="${esc(collection.id)}">संग्रह हटाएँ</button></div></article>`;
      }).join('');
    } catch (error) {
      root.innerHTML = empty(`संग्रह सुविधा अभी उपलब्ध नहीं: ${error.message || error}. एकीकृत SQL migration चलाएँ।`);
    }
  }

  async function createCollection(event) {
    event.preventDefault(); const api = client(); const user = await currentUser();
    if (!user) return notify('संग्रह बनाने के लिए लॉगिन करें।');
    const form = event.currentTarget; const name = new FormData(form).get('name')?.toString().trim();
    if (!name) return;
    const {error} = await api.from('sutradhar_reading_collections').insert({user_id:user.id,name:name.slice(0,80),description:''});
    if (error) return notify(`संग्रह नहीं बना: ${error.message}`);
    form.reset(); await loadCollections(); notify('नया निजी संग्रह बन गया।');
  }

  async function collectionAction(event) {
    const add = event.target.closest('[data-collection-add]');
    const remove = event.target.closest('[data-collection-remove]');
    const del = event.target.closest('[data-collection-delete]');
    const api = client(); const user = await currentUser(); if (!user) return;
    if (add) {
      const collectionId=add.dataset.collectionAdd; const select=document.querySelector(`[data-collection-select="${CSS.escape(collectionId)}"]`); const workId=select?.value;
      if (!workId) return notify('पहले जोड़ने के लिए रचना चुनें।');
      const existing = await api.from('sutradhar_reading_collection_items').select('id').eq('collection_id',collectionId).eq('work_id',workId).maybeSingle();
      if (existing.error) return notify(`संग्रह की जाँच नहीं हुई: ${existing.error.message}`);
      if (existing.data) return notify('यह रचना इस संग्रह में पहले से मौजूद है।');
      const {error}=await api.from('sutradhar_reading_collection_items').insert({collection_id:collectionId,work_id:workId,sort_order:Date.now()});
      if (error) return notify(`रचना नहीं जुड़ी: ${error.message}`);
      await loadCollections(); notify('रचना संग्रह में जोड़ दी गई।');
    } else if (remove) {
      const {error}=await api.from('sutradhar_reading_collection_items').delete().eq('id',remove.dataset.collectionRemove);
      if (error) return notify(`रचना नहीं हटी: ${error.message}`);
      await loadCollections();
    } else if (del) {
      if (!confirm('क्या यह संग्रह और इसकी सूची हटानी है? मूल रचनाएँ नहीं हटेंगी।')) return;
      const {error}=await api.from('sutradhar_reading_collections').delete().eq('id',del.dataset.collectionDelete).eq('user_id',user.id);
      if (error) return notify(`संग्रह नहीं हटा: ${error.message}`);
      await loadCollections();
    }
  }

  async function loadChallenges() {
    const api=client(); const root=$('studioChallenges'); if (!api||!root) return;
    try {
      const {data:rows,error}=await api.from('sutradhar_writing_challenges').select('id,title,prompt,starts_at,ends_at,status').in('status',['active','closed']).order('starts_at',{ascending:false}).limit(12);
      if (error) throw error;
      if (!rows?.length) { root.innerHTML=empty('अभी कोई सक्रिय लेखन चुनौती नहीं है। जल्द ही साहित्यिक विषय यहाँ दिखाई देंगे।'); return; }
      const ownPublished=worksCache.filter(w=>w.status==='published');
      const options=ownPublished.map(w=>`<option value="${esc(w.id)}">${esc(w.title)}</option>`).join('');
      const viewer=await currentUser().catch(()=>null);
      let ownEntries=[];
      if(viewer){
        const {data:entries,error:entryError}=await api.from('sutradhar_writing_challenge_entries').select('challenge_id,work_id').eq('author_id',viewer.id);
        if(entryError) console.warn('आपकी चुनौती सहभागिता लोड नहीं हुई:',entryError.message);
        ownEntries=entries||[];
      }
      root.innerHTML=rows.map(challenge=>{
        const active=challenge.status==='active' && new Date(challenge.ends_at).getTime()>Date.now();
        const submitted=ownEntries.some(x=>x.challenge_id===challenge.id);
        return `<article class="studio-challenge-card"><div class="studio-card-top"><strong>${esc(challenge.title)}</strong><span class="studio-badge">${active?'सक्रिय':'समाप्त'}</span></div><p>${esc(challenge.prompt)}</p><div class="studio-card-meta"><span>आरम्भ: ${dateFmt(challenge.starts_at)}</span><span>समाप्ति: ${dateFmt(challenge.ends_at)}</span><span>${submitted?'आपकी रचना प्रस्तुत है':'आपकी सहभागिता: अभी नहीं'}</span></div>${active&&ownPublished.length&&!submitted?`<div class="studio-card-actions"><select class="studio-entry-select" data-challenge-work="${esc(challenge.id)}"><option value="">अपनी प्रकाशित रचना चुनें…</option>${options}</select><button type="button" class="secondary-button" data-challenge-submit="${esc(challenge.id)}">रचना प्रस्तुत करें</button></div>`:''}</article>`;
      }).join('');
    } catch (error) { root.innerHTML=empty(`लेखन कोना लोड नहीं हुआ: ${error.message || error}. एकीकृत SQL migration चलाएँ।`); }
  }

  async function createChallenge(event) {
    event.preventDefault(); const api=client(); const user=await currentUser();
    if (!user || !isAdmin) return notify('नई चुनौती केवल अधिकृत एडमिन बना सकता है।');
    const form=event.currentTarget; const data=new FormData(form);
    const starts=new Date(data.get('starts_at')); const ends=new Date(data.get('ends_at'));
    if (!Number.isFinite(starts.getTime()) || !Number.isFinite(ends.getTime()) || ends<=starts) return notify('चुनौती की समाप्ति तिथि आरम्भ से आगे होनी चाहिए।');
    const payload={created_by:user.id,title:String(data.get('title')||'').trim(),prompt:String(data.get('prompt')||'').trim(),starts_at:starts.toISOString(),ends_at:ends.toISOString(),status:ends>Date.now()?'active':'closed'};
    const {error}=await api.from('sutradhar_writing_challenges').insert(payload);
    if (error) return notify(`चुनौती प्रकाशित नहीं हुई: ${error.message}`);
    form.reset(); await loadChallenges(); notify('साहित्यिक चुनौती प्रकाशित हो गई।');
  }

  async function submitChallengeEntry(button) {
    const api=client(); const user=await currentUser(); const challengeId=button.dataset.challengeSubmit;
    const select=document.querySelector(`[data-challenge-work="${CSS.escape(challengeId)}"]`); const workId=select?.value;
    if (!user) return notify('रचना प्रस्तुत करने के लिए लॉगिन करें।');
    if (!workId) return notify('पहले अपनी प्रकाशित रचना चुनें।');
    const existing = await api.from('sutradhar_writing_challenge_entries').select('id').eq('challenge_id',challengeId).eq('work_id',workId).maybeSingle();
    if (existing.error) return notify(`पहले की सहभागिता जाँची नहीं जा सकी: ${existing.error.message}`);
    if (existing.data) return notify('यह रचना पहले ही इस चुनौती में प्रस्तुत है।');
    const {error}=await api.from('sutradhar_writing_challenge_entries').insert({challenge_id:challengeId,author_id:user.id,work_id:workId});
    if (error) return notify(`रचना प्रस्तुत नहीं हुई: ${error.message}`);
    await loadChallenges(); notify('आपकी रचना चुनौती में प्रस्तुत हो गई।');
  }

  async function loadScheduledPublications() {
    const api=client(); const root=$('studioScheduledList'); if(!api||!root)return;
    try {
      const user=await currentUser(); if(!user){root.innerHTML=empty('निर्धारित प्रकाशन देखने के लिए लॉगिन करें।');return;}
      const {data,error}=await api.from('sutradhar_scheduled_publications').select('work_id,scheduled_for,created_at').eq('author_id',user.id).order('scheduled_for',{ascending:true});
      if(error)throw error;
      if(!data?.length){root.innerHTML=empty('कोई निर्धारित प्रकाशन नहीं है। लेखन संपादक में समय चुनकर नया प्रकाशन निर्धारित करें।');return;}
      const ids=data.map(x=>x.work_id); const {data:works,error:workError}=ids.length?await api.from('works').select('id,title').in('id',ids):{data:[],error:null};
      if(workError)throw workError;
      root.innerHTML=data.map(item=>`<article class="studio-scheduled-card"><div class="studio-card-top"><strong>${esc((works||[]).find(w=>w.id===item.work_id)?.title||'निर्धारित रचना')}</strong><span class="studio-badge">प्रतीक्षा में</span></div><div class="studio-card-meta"><span>${dateFmt(item.scheduled_for)}</span></div><div class="studio-card-actions"><button type="button" class="danger-button" data-schedule-cancel="${esc(item.work_id)}">निर्धारण रद्द करें</button></div></article>`).join('');
    } catch(error) { root.innerHTML=empty(`निर्धारित प्रकाशन सूची उपलब्ध नहीं: ${error.message || error}. SQL migration चलाएँ।`); }
  }

  async function cancelSchedule(workId) {
    const api=client(); const user=await currentUser();
    if(!user||!confirm('निर्धारित प्रकाशन रद्द करना है? रचना निजी ड्राफ्ट के रूप में रहेगी।'))return;
    const {error}=await api.from('sutradhar_scheduled_publications').delete().eq('work_id',workId).eq('author_id',user.id);
    if(error)return notify(`निर्धारण रद्द नहीं हुआ: ${error.message}`);
    await loadScheduledPublications(); notify('प्रकाशन का समय रद्द कर दिया गया। ड्राफ्ट सुरक्षित है।');
  }

  async function scheduleCurrentWork() {
    const api=client(); const user=await currentUser();
    if(!user)return notify('प्रकाशन निर्धारित करने के लिए पहले लॉगिन करें।');
    const {title,content,mainForm,subtype,categories,language}=valuesFromEditor();
    const scheduleValue=$('schedulePublishAt')?.value;
    const scheduledFor=new Date(scheduleValue);
    if(!title||!content||!mainForm||!categories.length)return notify('शीर्षक, सामग्री, रचना का रूप और कम-से-कम एक श्रेणी भरें।');
    if(mainForm!=='चंपू काव्य'&&!subtype)return notify('कृपया रचना का उपप्रकार चुनें।');
    if(categories.length>4)return notify('अधिकतम चार श्रेणियाँ चुनें।');
    if(!$('rightsCheck')?.checked)return notify('प्रकाशन अधिकार की स्व-घोषणा स्वीकार करें।');
    if(!Number.isFinite(scheduledFor.getTime())||scheduledFor.getTime()<Date.now()+5*60*1000)return notify('प्रकाशन का समय कम-से-कम पाँच मिनट आगे चुनें।');
    if(!confirm('मैं पुष्टि करता/करती हूँ कि इस रचना को प्रकाशित कराने का अधिकार मेरे पास है। चुने गए समय पर रचना स्वतः प्रकाशित होगी। क्या समय निर्धारित करें?'))return;

    let existingWork=null;
    const existingId=bridge()?.editingWorkId;
    if(existingId){
      const {data,error}=await api.from('works').select('id,author_id,status,series_id,part_number').eq('id',existingId).eq('author_id',user.id).maybeSingle();
      if(error)return notify(`मौजूदा ड्राफ्ट जाँचा नहीं जा सका: ${error.message}`);
      if(!data)return notify('यह रचना आपके खाते में उपलब्ध नहीं है।');
      if(data.status!=='draft')return notify('किसी प्रकाशित रचना को सीधे समयबद्ध नहीं किया जा सकता। पहले उसका निजी ड्राफ्ट बनाएँ।');
      existingWork=data;
    }

    const categoryResult=await api.from('categories').select('id,name').in('name',categories);
    if(categoryResult.error) return notify(`श्रेणियाँ नहीं मिलीं: ${categoryResult.error.message}`);
    const categoryMap=new Map((categoryResult.data||[]).map(x=>[x.name,x.id]));
    const categoryIds=categories.map(name=>categoryMap.get(name)).filter(Boolean);
    if(categoryIds.length!==categories.length)return notify('एक या अधिक श्रेणियाँ डेटाबेस में उपलब्ध नहीं हैं।');

    let seriesId=null,seriesTitle=null,partNumber=1;
    const mode=$('seriesMode')?.value||'standalone';
    try {
      if(mode==='new'){
        const titleValue=$('seriesTitle')?.value.trim(); if(!titleValue)throw new Error('धारावाहिक का नाम लिखें।');
        const {data,error}=await api.from('work_series').insert({author_id:user.id,title:titleValue,description:$('seriesDescription')?.value.trim()||'',status:$('seriesStatus')?.value||'ongoing'}).select('id,title').single();
        if(error)throw error; seriesId=data.id; seriesTitle=data.title;
      } else if(mode==='existing'){
        const id=$('existingSeries')?.value; if(!id)throw new Error('धारावाहिक चुनें।');
        const {data,error}=await api.from('work_series').select('id,title').eq('id',id).eq('author_id',user.id).single();
        if(error)throw error; seriesId=data.id; seriesTitle=data.title;
        if(existingWork?.series_id===seriesId){
          partNumber=Number(existingWork.part_number||1);
        } else {
          const {data:last,error:lastError}=await api.from('works').select('part_number').eq('series_id',seriesId).order('part_number',{ascending:false}).limit(1);
          if(lastError)throw lastError; partNumber=Number(last?.[0]?.part_number||0)+1;
        }
      }
      let coverUrl=null; const coverFile=$('storyCover')?.files?.[0]; if(coverFile)coverUrl=await bridge()?.uploadImage?.(coverFile,'covers');
      let workId=existingId||null;
      const payload={author_id:user.id,title,content,work_type:workType(mainForm,subtype),main_form:mainForm,subtype:subtype||null,status:'draft',self_declaration_accepted:true,content_language:language,series_id:seriesId,part_number:partNumber,series_title:seriesTitle};
      if(coverUrl)payload.cover_url=coverUrl;
      if(workId){
        const {error}=await api.from('works').update(payload).eq('id',workId).eq('author_id',user.id).eq('status','draft'); if(error)throw error;
        const {error:deleteCategoryError}=await api.from('work_categories').delete().eq('work_id',workId);
        if(deleteCategoryError)throw deleteCategoryError;
      } else {
        const {data,error}=await api.from('works').insert(payload).select('id').single(); if(error)throw error; workId=data.id;
      }
      const {error:categoryError}=await api.from('work_categories').insert(categoryIds.map(category_id=>({work_id:workId,category_id})));
      if(categoryError)throw categoryError;
      const {error:scheduleError}=await api.from('sutradhar_scheduled_publications').upsert({work_id:workId,author_id:user.id,scheduled_for:scheduledFor.toISOString()},{onConflict:'work_id'});
      if(scheduleError)throw scheduleError;
      if(seriesId){
        const {error:seriesUpdateError}=await api.from('work_series').update({status:$('seriesStatus')?.value||'ongoing'}).eq('id',seriesId).eq('author_id',user.id);
        if(seriesUpdateError)console.warn('धारावाहिक की स्थिति अपडेट नहीं हुई:',seriesUpdateError.message);
      }
      $('schedulePublishAt').value=''; $('writeDialog')?.close();
      notify('प्रकाशन समय निर्धारित हो गया। नियत समय पर स्वतः प्रकाशन के लिए Supabase का scheduled-publish job सक्रिय होना आवश्यक है।');
      await Promise.all([bridge()?.refreshWorks?.(),loadStudio()]);
    } catch(error) {
      notify(`समय निर्धारित नहीं हुआ: ${error.message||error}. रचना सुरक्षित रखने के लिए ड्राफ्ट की स्थिति जाँचें।`);
    }
  }

  async function loadModeration() {
    const api=client(); const root=$('studioReportsList'); if(!api||!root||!isAdmin)return;
    try {
      const {data:reports,error}=await api.from('content_reports').select('id,reporter_id,target_type,target_work_id,reason,details,created_at').order('created_at',{ascending:false}).limit(100);
      if(error)throw error;
      if(!reports?.length){root.innerHTML=empty('कोई सामग्री रिपोर्ट उपलब्ध नहीं है।');return;}
      const ids=reports.map(x=>x.id);
      const {data:actions,error:actionError}=await api.from('sutradhar_moderation_actions').select('report_id,action,created_at,note').in('report_id',ids).order('created_at',{ascending:false});
      if(actionError)console.warn('रिपोर्ट की समीक्षा स्थिति लोड नहीं हुई:',actionError);
      root.innerHTML=reports.map(report=>{
        const latest=(actions||[]).find(x=>x.report_id===report.id);
        return `<article class="studio-report-card"><div class="studio-card-top"><strong>${esc(report.reason||'सामग्री रिपोर्ट')}</strong><span class="studio-badge">${latest?`समीक्षित: ${esc(latest.action)}`:'समीक्षा लंबित'}</span></div><div class="studio-card-meta"><span>प्रकार: ${esc(report.target_type||'—')}</span><span>${dateFmt(report.created_at)}</span></div><p>${esc(report.details||'विवरण नहीं दिया गया।')}</p>${report.target_work_id?`<div class="studio-card-actions"><button type="button" class="secondary-button" data-admin-report-action="reviewed" data-report-id="${esc(report.id)}">समीक्षित</button><button type="button" class="secondary-button" data-admin-report-action="dismissed" data-report-id="${esc(report.id)}">रिपोर्ट निरस्त</button><button type="button" class="danger-button" data-admin-report-action="removed" data-report-id="${esc(report.id)}" data-work-id="${esc(report.target_work_id)}">रचना हटाएँ</button></div>`:`<div class="studio-card-actions"><button type="button" class="secondary-button" data-admin-report-action="reviewed" data-report-id="${esc(report.id)}">समीक्षित</button><button type="button" class="secondary-button" data-admin-report-action="dismissed" data-report-id="${esc(report.id)}">रिपोर्ट निरस्त</button></div>`}</article>`;
      }).join('');
    } catch(error) { root.innerHTML=empty(`रिपोर्ट लोड नहीं हुईं: ${error.message||error}`); }
  }

  async function applyModerationAction(button) {
    const api=client(); const user=await currentUser(); if(!user||!isAdmin)return notify('एडमिन अनुमति आवश्यक है。');
    const reportId=button.dataset.reportId; const action=button.dataset.adminReportAction; const workId=button.dataset.workId;
    if(action==='removed'){
      if(!confirm('यह रचना सार्वजनिक सूची से हटाई जाएगी। क्या आप सुनिश्चित हैं?'))return;
      const {error}=await api.from('works').update({status:'removed',updated_at:new Date().toISOString()}).eq('id',workId);
      if(error)return notify(`रचना नहीं हटाई गई: ${error.message}`);
    }
    const note=prompt('एडमिन समीक्षा टिप्पणी (वैकल्पिक):','')||'';
    const {error}=await api.from('sutradhar_moderation_actions').insert({report_id:reportId,admin_id:user.id,action,note:note.slice(0,1200)});
    if(error)return notify(`समीक्षा दर्ज नहीं हुई: ${error.message}`);
    await loadModeration(); notify('मॉडरेशन कार्रवाई दर्ज हो गई।');
    if(action==='removed')await bridge()?.refreshWorks?.();
  }


  let cloudDraftTimer = null;
  function scheduleExistingCloudDraftSave() {
    clearTimeout(cloudDraftTimer);
    const b = bridge();
    const workId = b?.editingWorkId;
    const existing = (b?.state?.stories || []).find(x => String(x.id) === String(workId));
    // Published content is never silently overwritten; only an already-saved private draft is auto-synced.
    if (!workId || existing?.status !== 'draft') return;
    cloudDraftTimer = setTimeout(async () => {
      try {
        const api = client(); const user = await currentUser();
        if (!user || user.id !== existing.authorId) return;
        const {title,content,mainForm,subtype,language} = valuesFromEditor();
        const {error} = await api.from('works').update({
          title: title || 'शीर्षक रहित मसौदा', content,
          work_type: workType(mainForm,subtype), main_form: mainForm || 'गद्य',
          subtype: subtype || null, content_language: language, updated_at: new Date().toISOString()
        }).eq('id',workId).eq('author_id',user.id).eq('status','draft');
        if (error) throw error;
        if ($('draftStatus')) $('draftStatus').textContent = 'क्लाउड ड्राफ्ट सुरक्षित';
      } catch (error) {
        console.warn('क्लाउड ड्राफ्ट स्वतः सुरक्षित नहीं हुआ:',error);
        if ($('draftStatus')) $('draftStatus').textContent = 'स्थानीय मसौदा सुरक्षित · क्लाउड सिंक लंबित';
      }
    }, 1200);
  }

  function addEditorEnhancements() {
    $('previewWorkButton')?.addEventListener('click',openPreview);
    $('closeWorkPreview')?.addEventListener('click',()=>$('workPreviewDialog')?.close());
    $('scheduleWorkButton')?.addEventListener('click',scheduleCurrentWork);
    $('storyTitle')?.addEventListener('input',()=>{if($('draftStatus'))$('draftStatus').textContent='स्थानीय मसौदा सुरक्षित';scheduleExistingCloudDraftSave();});
    $('storyBody')?.addEventListener('input',()=>{if($('draftStatus'))$('draftStatus').textContent='स्थानीय मसौदा सुरक्षित';scheduleExistingCloudDraftSave();});
    $('storyForm')?.addEventListener('submit',()=>{const s=$('schedulePublishAt');if(s)s.value='';},true);
  }

  function bindStudioEvents() {
    document.addEventListener('click', async event => {
      const tab=event.target.closest('[data-own-profile-pane="studio"]');
      if(tab) await loadStudio();
      const edit=event.target.closest('[data-studio-edit]');
      if(edit){ await bridge()?.openEditWork?.(edit.dataset.studioEdit); }
      const versions=event.target.closest('[data-studio-versions]');
      if(versions) await showVersions(versions.dataset.studioVersions);
      const restore=event.target.closest('[data-version-restore]');
      if(restore) await restoreVersion(restore.dataset.versionRestore,restore.dataset.versionWork);
      const move=event.target.closest('[data-series-move]');
      if(move) await moveSeriesPart(move.dataset.seriesId,move.dataset.workId,move.dataset.seriesMove);
      const removeDraft=event.target.closest('[data-studio-delete-draft]');
      if(removeDraft) await deleteDraft(removeDraft.dataset.studioDeleteDraft);
      if(event.target.closest('[data-collection-add],[data-collection-remove],[data-collection-delete]')) await collectionAction(event);
      const challenge=event.target.closest('[data-challenge-submit]');
      if(challenge) await submitChallengeEntry(challenge);
      const scheduled=event.target.closest('[data-schedule-cancel]');
      if(scheduled) await cancelSchedule(scheduled.dataset.scheduleCancel);
      const report=event.target.closest('[data-admin-report-action]');
      if(report) await applyModerationAction(report);
    });
    $('studioRefreshButton')?.addEventListener('click',loadStudio);
    $('collectionCreateForm')?.addEventListener('submit',createCollection);
    $('studioChallengeForm')?.addEventListener('submit',createChallenge);
  }

  function init() {
    addEditorEnhancements();
    bindStudioEvents();
    if ($('libraryView')) {
      $('libraryView').addEventListener('transitionend',()=>{if(!$('libraryView').classList.contains('hidden'))loadCollections();});
    }
    document.querySelectorAll('.nav-item[data-tab="library"]').forEach(button=>button.addEventListener('click',()=>setTimeout(loadCollections,0)));
    window.addEventListener('ss:auth-changed',()=>{loadCollections();loadStudio();});
    // Public bridge: app.js invokes this just before changing a work.
    window.SutradharStudio = {captureRevision,cachePublishedWorks,getOfflineWorks,syncBookmark};
    if (!$('studioStatus')) return;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
