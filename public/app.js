/* Bezares Social MKT — interacción del panel (sin dependencias). */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.remove('no-js');
  root.classList.add('js');

  document.addEventListener('click', function (e) {
    var t = e.target;
    // Mostrar / ocultar contraseña
    var pw = t.closest('.pw-toggle');
    if (pw) {
      var input = document.getElementById(pw.getAttribute('data-target'));
      if (input) {
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        pw.textContent = show ? 'Ocultar' : 'Mostrar';
        input.focus();
      }
      return;
    }
    // Ventanas de instrucciones
    var open = t.closest('[data-dialog]');
    if (open) {
      var dlg = document.getElementById(open.getAttribute('data-dialog'));
      if (dlg && dlg.showModal) dlg.showModal();
      return;
    }
    if (t.closest('[data-close]')) {
      var d = t.closest('dialog');
      if (d) d.close();
      return;
    }
    if (t.tagName === 'DIALOG') { // clic en el fondo
      t.close();
      return;
    }
    // Copiar texto
    var cp = t.closest('[data-copy]');
    if (cp) {
      var area = document.getElementById(cp.getAttribute('data-copy'));
      if (area && navigator.clipboard) {
        navigator.clipboard.writeText(area.value).then(function () {
          var old = cp.textContent;
          cp.textContent = '✓ Copiado';
          setTimeout(function () { cp.textContent = old; }, 1500);
        });
      }
      return;
    }
    // Confirmación
    var cf = t.closest('[data-confirm]');
    if (cf && !e.defaultPrevented && !window.confirm(cf.getAttribute('data-confirm'))) {
      e.preventDefault();
    }
  });

  // Indicador de trabajo al enviar formularios largos (generar, publicar, probar…)
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.hasAttribute('data-busy-form')) return;
    var btn = e.submitter;
    var msg = btn && btn.getAttribute('data-busy');
    if (!msg) return;
    // El botón desactivado no se envía: se copia su valor a un campo oculto.
    if (btn.name) {
      var h = document.createElement('input');
      h.type = 'hidden';
      h.name = btn.name;
      h.value = btn.value;
      form.appendChild(h);
    }
    form.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    var busy = document.getElementById('busy');
    if (busy) {
      document.getElementById('busy-msg').textContent = msg;
      busy.hidden = false;
    }
  });
  // Al volver con el botón «atrás», ocultar el indicador
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    var busy = document.getElementById('busy');
    if (busy) busy.hidden = true;
    document.querySelectorAll('[data-busy-form] button').forEach(function (b) { b.disabled = false; });
    var t = document.getElementById('post_text');
    if (t) t.dispatchEvent(new Event('input'));
  });

  // Selector de periodo: envía al cambiar
  document.querySelectorAll('form[data-autosubmit] select').forEach(function (s) {
    s.addEventListener('change', function () { s.form.submit(); });
  });

  // ¿El texto ya enlaza a alguna página de la misma web? (igual que PostText::links_to_site)
  window.bzsLinksToSite = function (text, url) {
    var host;
    try { host = new URL(url).hostname.replace(/^www\./i, ''); } catch (e) { return false; }
    return new RegExp('https?://(?:www\\.)?' + host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/[^\\s/]', 'i').test(text);
  };

  // Contadores de caracteres (X cuenta los enlaces como 23 y los emojis como 2)
  function tweetLength(text) {
    text = text.replace(/https?:\/\/\S+/g, '12345678901234567890123');
    var n = 0;
    for (var ch of text) { n += ch.codePointAt(0) > 0x2FFF ? 2 : 1; }
    return n;
  }
  document.querySelectorAll('textarea[data-count]').forEach(function (ta) {
    var out = document.querySelector('.counter[data-for="' + ta.id + '"]');
    var max = parseInt(ta.getAttribute('data-count'), 10);
    var isTweet = ta.hasAttribute('data-tweet');
    function update() {
      if (!out) return;
      var text = ta.value;
      var n;
      if (isTweet) {
        n = tweetLength(text);
      } else {
        n = Array.from(text).length;
      }
      out.textContent = n + ' / ' + max + ' caracteres';
      out.classList.toggle('over', n > max);
    }
    ta.addEventListener('input', update);
    update();
  });

  // Los botones de publicar se activan cuando hay texto para LinkedIn, Facebook o Instagram (el tweet solo se copia)
  var pubs = document.querySelectorAll('button[value="publish"], button[value="schedule"]');
  if (pubs.length) {
    var areas = ['post_text', 'fb_text', 'ig_text'].map(function (id) { return document.getElementById(id); }).filter(Boolean);
    var check = function () {
      var has = areas.some(function (a) { return a.value.trim() !== ''; });
      pubs.forEach(function (b) { b.disabled = !has; });
    };
    areas.forEach(function (a) { a.addEventListener('input', check); });
    check();
  }
  // Botones que exigen un campo relleno («Aplicar cambios», «Programar»). El aviso se quita al pulsar
  // cualquier otro botón: si no, el campo vacío bloquearía también «Publicar ahora».
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || !b.form) return;
    b.form.querySelectorAll('button[data-requires]').forEach(function (r) {
      var f = document.getElementById(r.getAttribute('data-requires'));
      if (f) f.setCustomValidity('');
    });
    var field = b.hasAttribute('data-requires') && document.getElementById(b.getAttribute('data-requires'));
    if (field && !field.value.trim()) {
      e.preventDefault();
      field.setCustomValidity(b.getAttribute('data-requires-msg') || 'Rellena este campo');
      field.reportValidity();
    }
  }, true);
  document.querySelectorAll('button[data-requires]').forEach(function (r) {
    var f = document.getElementById(r.getAttribute('data-requires'));
    if (f) f.addEventListener('input', function () { f.setCustomValidity(''); });
  });
})();

/* Vista previa estilo LinkedIn: se actualiza mientras se escribe. Se construye con nodos de texto (nunca HTML del usuario). */
(function () {
  'use strict';
  var box = document.getElementById('li-preview');
  if (!box) return;
  var textEl = document.getElementById('lip-text');
  var moreBtn = document.getElementById('lip-more');
  var media = document.getElementById('lip-media');
  var post = document.getElementById('post_text');
  var net = 'linkedin', head = document.getElementById('lip-net');
  var same = document.querySelector('[data-same]');
  // El texto de la red elegida: Facebook e Instagram, el suyo (o el de LinkedIn si está vacío o con «mismo texto»)
  var source = function () {
    var id = { linkedin: 'post_text', facebook: 'fb_text', instagram: 'ig_text', x: 'tweet_text' }[net];
    var own = document.getElementById(id);
    if (net !== 'x' && net !== 'linkedin' && (!own || !own.value.trim() || (same && same.checked))) own = post;
    if (writing()) return ownText.value; // antes de continuar con «Escribir yo»: el post que se está escribiendo
    return own ? own.value : '';
  };
  // «✍️ Escribir yo» antes de continuar (aún no hay textos): la vista previa sigue a «Tu post» y a su foto
  var ownText = document.getElementById('own_text'), ownPhoto = document.getElementById('own_photo'), pubForm = box.closest('form');
  var writing = function () { return !!(ownText && pubForm && pubForm.classList.contains('pub-own') && !(post && post.value.trim())); };
  var photo = document.getElementById('photo');
  var link = document.querySelector('input[name="news_url"]');
  var addLink = document.querySelector('input[name="add_link"]');
  var title = box.getAttribute('data-title') || '';
  var expanded = false;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // Texto con saltos de línea, #hashtags y enlaces en azul como en LinkedIn.
  function renderText(text) {
    textEl.textContent = '';
    if (!text.trim()) {
      textEl.appendChild(el('span', 'lip-empty', 'El texto del post aparecerá aquí cuando lo generes o lo escribas.'));
      return;
    }
    var re = /(https?:\/\/\S+|#[\p{L}\p{N}_]+|\n)/gu;
    var last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) textEl.appendChild(document.createTextNode(text.slice(last, m.index)));
      var tok = m[0];
      if (tok === '\n') textEl.appendChild(document.createElement('br'));
      else textEl.appendChild(el('span', tok[0] === '#' ? 'tag' : 'url', tok));
      last = m.index + tok.length;
    }
    if (last < text.length) textEl.appendChild(document.createTextNode(text.slice(last)));
  }

  function host(u) {
    try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; }
  }

  function update() {
    var text = source();
    var sameImg = document.getElementById('same-img'), own = document.getElementById('img_' + net);
    var img = !(sameImg && sameImg.checked) && own && own.value.trim() ? own.value.trim() : (photo ? photo.value.trim() : ''); // la de esa red, o la de siempre
    if (writing()) img = ownPhoto ? ownPhoto.value.trim() : '';
    var url = writing() ? '' : (link ? link.value : '');
    // En Instagram no hay enlaces; el tweet se copia tal cual (ya lleva el suyo)
    var withLink = addLink && addLink.checked && url && net !== 'instagram' && net !== 'x';
    var hasImg = /^https:\/\/\S+$/i.test(img) || img.indexOf(location.origin + '/generadas/') === 0; // las generadas aquí, también en una copia local sin https
    // Mismo criterio que al publicar: con foto, el enlace va al final del texto; sin foto, como tarjeta.
    if (withLink && hasImg && !window.bzsLinksToSite(text, url) && text.trim()) text += '\n\n🔗 ' + url;
    renderText(text);

    textEl.classList.toggle('clamp', !expanded);
    moreBtn.hidden = expanded || textEl.scrollHeight <= textEl.clientHeight + 2;

    media.textContent = '';
    if (hasImg) {
      var im = el('img');
      im.alt = '';
      im.src = img;
      media.appendChild(im);
    } else if (net === 'instagram') {
      media.appendChild(el('div', 'lip-noimg', 'Instagram necesita una foto: pega su enlace arriba o genérala con IA.'));
    } else if (withLink) {
      var card = el('div', 'lip-card');
      card.appendChild(el('div', 'lip-card-img', '📰'));
      var info = el('div');
      info.appendChild(el('b', null, title || url));
      info.appendChild(el('span', null, host(url)));
      card.appendChild(info);
      media.appendChild(card);
    }
  }

  moreBtn.addEventListener('click', function () { expanded = true; update(); });
  ['post_text', 'fb_text', 'ig_text', 'tweet_text'].forEach(function (id) { var a = document.getElementById(id); if (a) a.addEventListener('input', update); });
  document.addEventListener('bzsimg', update);
  // Estilo de cada red: cabecera, botones y orden (Instagram: la imagen primero y el texto debajo). Los textos llegan del servidor.
  var labels = {}; try { labels = JSON.parse(box.getAttribute('data-labels') || '{}'); } catch (x) {}
  var restyle = function () {
    var L = labels[net] || {}, set = function (id, v) { var n = document.getElementById(id); if (n) { n.textContent = v || ''; n.hidden = !v; } };
    box.className = 'lip lip-' + net;
    textEl.setAttribute('data-handle', box.getAttribute('data-handle') || ''); // Instagram: la cuenta delante del texto
    set('lip-sub', L.sub); set('lip-time', L.time); set('lip-follow', L.follow); set('lip-stats', L.stats);
    set('lip-handle', net === 'x' || net === 'instagram' ? (net === 'x' ? '@' : '') + (box.getAttribute('data-handle') || '') : '');
    var acts = document.getElementById('lip-actions');
    if (acts && L.actions) { acts.textContent = ''; L.actions.forEach(function (a) { acts.appendChild(el('span', null, a)); }); }
  };
  document.addEventListener('bzsnettab', function (e) {
    net = e.detail || 'linkedin'; expanded = false;
    restyle();
    if (head) head.textContent = '· así se verá en ' + ({ linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X' }[net]);
    update();
  });
  if (same) same.addEventListener('change', update);
  if (photo) photo.addEventListener('input', update);
  [ownText, ownPhoto].forEach(function (n) { if (n) n.addEventListener('input', update); });
  document.addEventListener('bzspubmode', update);
  if (addLink) addLink.addEventListener('change', update);
  update();
})();

/* Respuestas y menciones: aviso de las nuevas (menú, pestaña y, si se activa, notificación del navegador) y propuesta con IA. */
(function () {
  'use strict';
  var title = document.title;
  var words = { respuestas: ['respuesta nueva', 'respuestas nuevas'], menciones: ['mención nueva', 'menciones nuevas'] };
  var badges = {};
  document.querySelectorAll('.nav-new[data-new]').forEach(function (b) {
    badges[b.getAttribute('data-new')] = { el: b, latest: parseInt(b.getAttribute('data-latest'), 10) || 0, n: parseInt(b.textContent, 10) || 0 };
  });
  var keys = Object.keys(badges);
  function show() {
    var total = 0;
    keys.forEach(function (k) {
      badges[k].el.textContent = badges[k].n;
      badges[k].el.hidden = !badges[k].n;
      total += badges[k].n;
    });
    document.title = (total ? '(' + total + ') ' : '') + title;
  }
  if (keys.length) {
    show();
    var notify = function (news) {
      var text = news.map(function (k) { return badges[k].n + ' ' + words[k][badges[k].n === 1 ? 0 : 1]; }).join(' y ');
      var href = '/' + news[0] + '?f=nuevas';
      var old = document.querySelector('.toast');
      if (old) old.remove();
      var t = document.createElement('a');
      t.className = 'toast';
      t.href = href;
      t.textContent = '💬 ' + text;
      document.body.appendChild(t);
      // Sin el contenido: la notificación puede verse con la pantalla bloqueada.
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          var nt = new Notification('Bezares Social MKT', { body: text, tag: 'bzs-nuevas', icon: '/favicon.svg' });
          nt.onclick = function () { window.focus(); location.href = href; };
        } catch (e) { /* algunos navegadores móviles no lo permiten */ }
      }
    };
    var timer = setInterval(function () {
      fetch('/respuestas/estado', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
        if (r.status === 401) { clearInterval(timer); return null; } // sesión cerrada
        return r.ok ? r.json() : null;
      }).then(function (d) {
        if (!d) return;
        var news = [];
        keys.forEach(function (k) {
          if (!d[k] || typeof d[k].n !== 'number') return;
          badges[k].n = d[k].n;
          if (d[k].n && d[k].latest > badges[k].latest) news.push(k);
          badges[k].latest = Math.max(badges[k].latest, d[k].latest);
        });
        show();
        if (news.length) notify(news);
      }).catch(function () { /* sin conexión: se reintenta */ });
    }, 60000);
  }

  var on = document.getElementById('notif-on');
  if (on) {
    if (!('Notification' in window) || Notification.permission !== 'default') on.hidden = true;
    on.addEventListener('click', function () {
      Notification.requestPermission().then(function (p) { if (p !== 'default') on.hidden = true; });
    });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-ai]');
    if (!b) return;
    var area = document.getElementById(b.getAttribute('data-ai'));
    if (!area || (area.value.trim() && !window.confirm('¿Sustituir lo que has escrito por la propuesta de ChatGPT?'))) return;
    var msg = b.parentNode.querySelector('.ai-msg');
    var label = b.textContent;
    var data = new FormData();
    data.append('csrf', b.form.querySelector('input[name=csrf]').value);
    data.append('id', b.form.querySelector('input[name=id]').value);
    data.append('action', 'ai');
    b.disabled = true;
    b.textContent = 'Generando…';
    msg.textContent = '';
    fetch(b.form.getAttribute('action'), { method: 'POST', body: data, credentials: 'same-origin' }).then(function (r) {
      return r.json();
    }).then(function (d) {
      if (d.text) {
        area.value = d.text;
        area.dispatchEvent(new Event('input'));
        area.focus();
      } else {
        msg.textContent = d.error || 'No se ha podido generar.';
      }
    }).catch(function () {
      msg.textContent = 'No se ha podido generar. Recarga la página y vuelve a intentarlo.';
    }).then(function () {
      b.disabled = false;
      b.textContent = label;
    });
  });
})();

/* Publicar: un texto para cada red en pestañas. «Usar el mismo texto…» deja una sola (LinkedIn, Facebook e Instagram) y X.
   La pestaña elegida se avisa con «bzsnettab» (la vista previa la sigue); el punto verde, si esa red ya tiene texto. */
(function () {
  'use strict';
  var nt = document.querySelector('[data-net-tabs]');
  if (!nt) return;
  var tabs = nt.querySelectorAll('[data-tab]'), panes = nt.querySelectorAll('[data-pane]'), same = nt.querySelector('[data-same]');
  var show = function (net) {
    tabs.forEach(function (t) { var on = t.getAttribute('data-tab') === net; t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
    panes.forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== net; });
    document.dispatchEvent(new CustomEvent('bzsnettab', { detail: net }));
  };
  tabs.forEach(function (t) { t.addEventListener('click', function () { show(t.getAttribute('data-tab')); }); });
  if (same) same.addEventListener('change', function () {
    nt.classList.toggle('nt-same', same.checked);
    var cur = nt.querySelector('[data-tab].on');
    show(same.checked && cur && /facebook|instagram/.test(cur.getAttribute('data-tab')) ? 'linkedin' : (cur ? cur.getAttribute('data-tab') : 'linkedin'));
  });
  nt.querySelectorAll('textarea[data-net]').forEach(function (a) {
    var dot = nt.querySelector('[data-tab="' + a.getAttribute('data-net') + '"] .nt-dot');
    a.addEventListener('input', function () { if (dot) dot.hidden = !a.value.trim(); });
  });
})();

/* Imagen con IA: se encarga, se consulta su estado y se pone como foto. */
(function () {
  'use strict';
  var btn = document.getElementById('img-gen');
  if (!btn) return;
  var photo = document.getElementById('photo');
  var msg = document.getElementById('img-msg');
  var form = btn.closest('form');
  var label = btn.textContent;
  var timer = null;
  var run = 0;
  function say(text, bad) {
    msg.textContent = text;
    msg.classList.toggle('worse', !!bad);
  }
  function end(text, bad) {
    clearInterval(timer);
    timer = null;
    run += 1; // las respuestas pendientes de este encargo ya no cuentan
    btn.disabled = false;
    btn.textContent = label;
    say(text, bad);
  }
  btn.addEventListener('click', function () {
    if (timer) return;
    var perNet = !(document.getElementById('same-img') || {}).checked; // por defecto, una para cada red
    if (!perNet && photo.value.trim() && !window.confirm('¿Sustituir la foto actual por la imagen nueva?')) return;
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    var id = Array.from(bytes).map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    var mine = run;
    var started = Date.now();
    var data = new FormData();
    data.append('id', id);
    data.append('per_net', perNet ? '1' : '');
    ['csrf', 'title', 'source', 'post_text'].forEach(function (k) {
      var f = form.querySelector('[name="' + k + '"]');
      data.append(k, f ? f.value : '');
    });
    btn.disabled = true;
    btn.textContent = 'Generando…';
    say('Generando la imagen… No cierres ni cambies de página.');
    fetch('/imagen', { method: 'POST', body: data, credentials: 'same-origin' }).then(function (r) {
      return r.json();
    }).then(function (d) {
      if (mine === run && d.error) end(d.error, true);
    }).catch(function () { /* respuesta cortada: el estado dirá si sigue en marcha */ });
    timer = setInterval(function () {
      var secs = Math.round((Date.now() - started) / 1000);
      if (secs > (perNet ? 620 : 320)) { end('La imagen ha tardado demasiado. Vuelve a intentarlo.', true); return; }
      say((perNet ? 'Generando las imágenes de cada red… ' : 'Generando la imagen… ') + secs + ' s. No cierres ni cambies de página.');
      fetch('/imagen/estado?id=' + id, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
        return r.json();
      }).then(function (d) {
        if (mine !== run) return;
        if (d.status === 'done' && d.urls) { // una para cada red
          Object.keys(d.urls).forEach(function (n) { window.bzsSetNetImg(n, d.urls[n]); });
          end('✓ Imágenes listas: cada red con su formato. Míralas en la vista previa, pestaña a pestaña.');
        } else if (d.status === 'done') {
          photo.value = d.url;
          photo.dispatchEvent(new Event('input'));
          end('✓ Imagen lista: la tienes en la vista previa y en «Enlace de la foto».');
        } else if (d.status === 'error') {
          end(d.error, true);
        } else if (d.status === 'unknown' && secs > 20) {
          end('El servidor no ha recibido el encargo. Recarga la página y vuelve a intentarlo.', true);
        }
      }).catch(function () { /* sin conexión: se reintenta */ });
    }, 3000);
  });
  // Enviar el formulario a mitad perdería la imagen
  form.addEventListener('submit', function (e) {
    if (timer && !window.confirm('La imagen se está generando. Si continúas, no se usará. ¿Continuar?')) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
})();

/* Una imagen para cada red: miniaturas con su formato; ✕ la quita (esa red usa entonces la foto de siempre). */
(function () {
  'use strict';
  var same = document.getElementById('same-img'), box = document.getElementById('img-nets'), fmt = document.querySelector('.img-fmt');
  window.bzsSetNetImg = function (net, url) {
    var input = document.getElementById('img_' + net), fig = box && box.querySelector('[data-img-net="' + net + '"]');
    if (input) input.value = url || '';
    if (fig) {
      fig.hidden = !url;
      var im = fig.querySelector('img'), a = fig.querySelector('a');
      if (im) im.src = url || '';
      if (a) a.href = url || '#';
    }
    document.dispatchEvent(new Event('bzsimg'));
  };
  if (!same || !box) return;
  same.addEventListener('change', function () { box.hidden = same.checked; if (fmt) fmt.hidden = same.checked; document.dispatchEvent(new Event('bzsimg')); });
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-img-del]');
    if (b) window.bzsSetNetImg(b.getAttribute('data-img-del'), '');
  });
})();

// Listados archivados por mes (Chats, Publicaciones): la cabecera de cada mes lo abre y lo pliega
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-month-toggle]');
  if (!b) return;
  var g = b.closest('.mgroup') || b.closest('tbody'); // un mes de tabla o de fichas
  g.classList.toggle('closed');
  b.setAttribute('aria-expanded', String(!g.classList.contains('closed')));
});
// Al volver a una respuesta o mención concreta (#c12, #m5), abrir su mes aunque esté plegado
(function () {
  var t = location.hash && document.getElementById(location.hash.slice(1));
  var g = t && t.closest && t.closest('.mgroup.closed');
  if (!g) return;
  g.classList.remove('closed');
  var b = g.querySelector('[data-month-toggle]');
  if (b) b.setAttribute('aria-expanded', 'true');
  t.scrollIntoView();
})();
/* Listados en el móvil (table.tbl-compact): cada fila en dos o tres líneas, con la etiqueta de cada dato en línea */
(function () {
  if (!window.matchMedia || !window.matchMedia('(max-width: 640px), (pointer: coarse) and (max-height: 500px)').matches) return;
  document.querySelectorAll('table.tbl-compact').forEach(function (t) {
    var ths = t.tHead ? Array.prototype.slice.call(t.tHead.rows[0].cells) : [];
    var names = ths.map(function (th) { return th.textContent.trim(); });
    var firstCol = ths.findIndex(function (th) { return th.classList.contains('m-first'); });
    Array.prototype.forEach.call(t.tBodies, function (tb) {
      Array.prototype.forEach.call(tb.rows, function (tr) {
        var col = 0, done = false;
        Array.prototype.forEach.call(tr.cells, function (td) {
          var single = tr.cells.length === 1;
          var name = single ? '' : (names[col] || '');
          var i = col;
          col += td.colSpan || 1;
          td.setAttribute('data-label', name);
          var empty = !td.textContent.trim() && !td.querySelector('input,select,img,svg,button,a');
          var chk = td.querySelector('input[type=checkbox]') && !td.textContent.trim();
          td.classList.toggle('blank', empty);
          td.classList.toggle('chk', !!chk || td.classList.contains('chk'));
          td.classList.toggle('nolabel', name === '' || !!chk);
          if (single || (!done && !empty && !chk && (firstCol < 0 || i === firstCol))) { td.classList.add('first', 'nolabel'); done = true; }
        });
      });
    });
    t.classList.add('m-cmp');
  });
})();

/* Publicar: «✨ Con IA | ✍️ Escribir yo». Con «Escribir yo», el post propio pasa tal cual al paso de revisar y publicar,
   sin IA. Se recuerda la última elección. */
(function () {
  'use strict';
  var form = document.querySelector('form.publish');
  var inp = form && form.querySelector('[data-mode-input]'), tabs = form ? form.querySelectorAll('.pub-mode [data-mode]') : [];
  if (!inp || !tabs.length) return;
  var set = function (m) {
    inp.value = m;
    form.classList.toggle('pub-own', m === 'own');
    Array.prototype.forEach.call(tabs, function (b) {
      var on = b.getAttribute('data-mode') === m;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.dispatchEvent(new CustomEvent('bzspubmode', { detail: m }));
  };
  var m = inp.value;
  if (!m) { try { m = localStorage.getItem('pub-mode') || ''; } catch (e) {} }
  set(m === 'own' ? 'own' : '');
  Array.prototype.forEach.call(tabs, function (b) {
    b.addEventListener('click', function () {
      var v = b.getAttribute('data-mode');
      set(v);
      try { localStorage.setItem('pub-mode', v); } catch (e) {}
      var f = document.getElementById(v === 'own' ? 'own_text' : 'in1');
      if (f) f.focus();
    });
  });
})();

/* Publicar en el móvil: la vista previa es el editor. Arriba, las redes; debajo, el post tal como saldrá (se toca el
   texto para cambiarlo); imagen, cambios con IA y enlace en tres botones; y «Publicar» siempre a mano en una barra fija,
   que abre una hoja con las redes, programar y publicar ahora. Antes de generar, solo se ve el contenido.
   En el ordenador, lo mismo, pero la hoja «Publicar» es un panel fijo a la derecha (redes, enlace, cuándo y el botón). */
(function () {
  'use strict';
  var form = document.querySelector('form.publish');
  if (!form) return;
  var mob = window.matchMedia('(max-width:640px)').matches;
  var main = form.querySelector('.pub-main'), cards = main ? main.querySelectorAll(':scope > .card') : [];
  var content = cards[0], texts = cards[1], nt = form.querySelector('[data-net-tabs]'), prev = form.querySelector('.preview-card');
  if (!content || !texts || !nt || !prev) return;
  form.classList.add('pub-m', mob ? 'pub-mob' : 'pub-d');
  if (texts.classList.contains('card-dim')) { // antes de generar: solo el contenido y «Generar» siempre a mano abajo
    form.classList.add('pub-m-empty');
    texts.hidden = true;
    var how = document.createElement('ol'); how.className = 'pb-how';
    ['Pega el enlace de una noticia o un texto', 'La IA escribe el post para cada red', 'Lo revisas en la vista previa y publicas'].forEach(function (x) { var li = document.createElement('li'); li.textContent = x; how.appendChild(li); });
    how.setAttribute('data-ia', '');
    var iaf = content.querySelector('.ia-fields') || content;
    iaf.insertBefore(how, iaf.firstChild);
    var extra = ['#in2', '#photo'].map(function (s) { var n = content.querySelector(s); return n ? n.closest('.field') : null; }).filter(Boolean);
    if (extra.length) {
      var det = document.createElement('details'); det.className = 'pb-more';
      var sum = document.createElement('summary'); sum.textContent = 'Más opciones (opcional)'; det.appendChild(sum);
      extra[0].parentNode.insertBefore(det, extra[0]);
      extra.forEach(function (f) { det.appendChild(f); });
    }
    var row = content.querySelector('.actions-row');
    if (row && mob) { row.className = 'pb-foot pb-foot-gen'; form.appendChild(row); form.classList.add('pub-m-has'); }
    return;
  }
  form.classList.add('pub-m-has');
  texts.classList.add('pb-texts');
  var el = function (tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  var btn = function (cls, icon, label) { var b = el('button', cls); b.type = 'button'; if (icon) b.appendChild(el('i', null, icon)); b.appendChild(el('span', null, label)); return b; };

  // el contenido, plegado en una línea (se abre para cambiarlo y volver a generar)
  var val = function (sel) { var n = form.querySelector(sel); return n ? n.value.trim() : ''; };
  var src = el('button', 'pb-src'); src.type = 'button'; src.setAttribute('aria-expanded', 'false');
  var sd = el('div'); sd.appendChild(el('b', null, val('input[name="title"]') || val('input[name="news_url"]') || val('#in1').slice(0, 80) || val('#own_text').slice(0, 80) || 'Contenido'));
  sd.appendChild(el('small', null, 'Cambiar el contenido'));
  src.appendChild(el('span', null, '📰')); src.appendChild(sd); src.appendChild(el('span', 'pb-chev', '›'));
  main.insertBefore(src, content);
  content.hidden = true;
  src.addEventListener('click', function () { content.hidden = !content.hidden; src.setAttribute('aria-expanded', content.hidden ? 'false' : 'true'); });

  // el post debajo de las redes; al tocar el texto se edita ahí mismo
  var tabs = nt.querySelector('.nt-tabs');
  tabs.parentNode.insertBefore(prev, tabs.nextSibling);
  var pen = el('p', 'pb-pen', mob ? '✎ Toca el texto para cambiarlo' : '✎ Haz clic en el texto para cambiarlo');
  prev.appendChild(pen);
  var done = btn('btn btn-primary btn-sm', '', '✓ Listo');
  var bar = el('div', 'pb-editbar'); bar.appendChild(done); nt.appendChild(bar);
  var edit = function (on) {
    nt.classList.toggle('pb-editing', on);
    if (on) { var a = nt.querySelector('.nt-pane:not([hidden]) textarea'); if (a) a.focus(); }
    else prev.scrollIntoView({ block: 'nearest' });
  };
  var lt = document.getElementById('lip-text');
  if (lt) lt.addEventListener('click', function () { edit(true); });
  pen.addEventListener('click', function () { edit(true); });
  done.addEventListener('click', function () { edit(false); });
  document.addEventListener('bzsnettab', function () { if (nt.classList.contains('pb-editing')) edit(true); });

  // herramientas: pedir cambios, imagen con IA y enlace
  var revise = form.querySelector('.revise:not(.imggen)'), img = form.querySelector('.imggen'), link = form.querySelector('input[name="add_link"]');
  var tools = el('div', 'pb-tools');
  var after = prev;
  var tool = function (icon, label, box) {
    var b = btn('', icon, label);
    tools.appendChild(b);
    if (box) {
      box.hidden = !(box.querySelector('textarea') && box.querySelector('textarea').value.trim());
      b.classList.toggle('on', !box.hidden);
      b.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
      b.addEventListener('click', function () {
        box.hidden = !box.hidden;
        b.classList.toggle('on', !box.hidden);
        b.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
        if (!box.hidden) { var f = box.querySelector('textarea'); if (f) f.focus(); else box.scrollIntoView({ block: 'nearest' }); }
      });
    }
    return b;
  };
  nt.parentNode.insertBefore(tools, nt.nextSibling);
  if (revise) { tool('✨', 'Pedir cambios', revise); tools.parentNode.insertBefore(revise, tools.nextSibling); }
  if (img) {
    var ib = tool('🖼', 'Imagen con IA', img);
    tools.parentNode.insertBefore(img, tools.nextSibling);
    var media = document.getElementById('lip-media');
    if (media) media.addEventListener('click', function () { if (img.hidden) ib.click(); });
  }
  if (link) {
    var lb = tool('🔗', '', null), ls = lb.querySelector('span');
    var sync = function () { ls.textContent = link.checked ? 'Enlace: sí' : 'Enlace: no'; lb.classList.toggle('on', link.checked); lb.setAttribute('aria-pressed', link.checked ? 'true' : 'false'); };
    lb.addEventListener('click', function () { link.checked = !link.checked; link.dispatchEvent(new Event('change', { bubbles: true })); sync(); });
    link.addEventListener('change', sync);
    sync();
  }

  var nets = texts.querySelector('.netchecks'), lab = nets ? nets.previousElementSibling : null, sw = link ? link.closest('.switch') : null, pbar = texts.querySelector('.publish-bar');
  var label = function () {
    var n = nets ? nets.querySelectorAll('input:checked').length : 0;
    return !n ? '🚀 Publicar' : (n === 1 ? '🚀 Publicar en 1 red' : '🚀 Publicar en {n} redes'.replace('{n}', n));
  };

  if (!mob) { // en el ordenador: panel «Publicar» a la derecha, fijo al bajar
    var grid = form.querySelector('.pub-grid'), panel = el('aside', 'card pb-panel');
    panel.appendChild(el('h2', null, '🚀 Publicar'));
    [lab, nets, sw, pbar].forEach(function (n) { if (n) panel.appendChild(n); });
    if (sw) { var swb = sw.querySelector('b'); if (swb) swb.textContent = 'Enlace a la noticia'; }
    grid.appendChild(panel);
    var now = pbar ? pbar.querySelector('button[value="publish"]') : null;
    if (now) {
      var sync2 = function () { now.textContent = label(); };
      if (nets) nets.addEventListener('change', sync2);
      sync2();
    }
    return;
  }

  // hoja «Publicar»: redes, enlace, programar y publicar ahora
  var scrim = el('div', 'pb-scrim'), sheet = el('div', 'pb-sheet');
  sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', 'Publicar');
  var head = el('div', 'pb-sheet-h'); head.appendChild(el('b', null, 'Publicar'));
  var x = el('button', 'pb-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Cerrar'); head.appendChild(x);
  var body = el('div', 'pb-sheet-b');
  sheet.appendChild(head); sheet.appendChild(body);
  [lab, nets, sw, pbar].forEach(function (n) { if (n) body.appendChild(n); });
  form.appendChild(scrim); form.appendChild(sheet);
  var open = function (focusWhen) {
    scrim.classList.add('open'); sheet.classList.add('open'); document.documentElement.classList.add('fs-lock');
    var w = document.getElementById('when');
    if (focusWhen && w) setTimeout(function () { w.focus(); }, 260);
  };
  var close = function () { scrim.classList.remove('open'); sheet.classList.remove('open'); document.documentElement.classList.remove('fs-lock'); };
  scrim.addEventListener('click', close); x.addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet.classList.contains('open')) close(); });

  // barra fija de abajo
  var foot = el('div', 'pb-foot');
  var cal = el('button', 'btn btn-secondary', '📅'); cal.type = 'button'; cal.setAttribute('aria-label', 'Programar');
  var go = el('button', 'btn btn-primary'); go.type = 'button';
  foot.appendChild(cal); foot.appendChild(go); form.appendChild(foot);
  var count = function () { go.textContent = label(); };
  if (nets) nets.addEventListener('change', count);
  count();
  go.addEventListener('click', function () { open(false); });
  cal.addEventListener('click', function () { open(true); });
})();
