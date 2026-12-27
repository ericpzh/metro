import { msg } from '../studio-i18n.js';

export function setupMusic({ ready, engine }) {
  const root = document.getElementById('music-tracks');
  const player = document.getElementById('music-player');
  const now = document.getElementById('music-now');
  let tracks = [];
  let current = -1;
  let token = 0;
  let node;
  player.volume = 0.35;
  async function play(index) {
    const request = ++token;
    try {
      player.pause();
      await ready();
      if (request !== token) return;
      if (!node) {
        node = engine.context.createMediaElementSource(player);
        node.connect(engine.buses.master);
      }
      current = (index + tracks.length) % tracks.length;
      const track = tracks[current];
      player.src = new URL('./sounds/music/' + track.file, document.baseURI).href;
      now.textContent = `${track.title} · ${track.author}`;
      root.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === current)));
      await player.play();
    } catch (error) {
      if (request === token) now.textContent = msg('sounds_music_play_error', { error: error.message });
    }
  }
  function stop() {
    ++token;
    player.pause();
  }
  player.onended = () => {
    if (document.getElementById('music-cycle').checked) void play(current + 1);
  };
  player.onerror = () => {
    now.textContent = msg('sounds_music_unavailable');
  };
  document.getElementById('music-start').onclick = () => void play(current < 0 ? 0 : current);
  document.getElementById('music-next').onclick = () => {
    if (tracks.length) void play(current + 1);
  };
  fetch(new URL('./sounds/music/manifest.json', document.baseURI))
    .then(r => {
      if (!r.ok) throw Error(r.status);
      return r.json();
    })
    .then(data => {
      tracks = data;
      for (const [i, track] of tracks.entries()) {
        const card = document.createElement('article');
        const title = document.createElement('h3');
        title.textContent = track.title;
        const description = document.createElement('p');
        description.textContent = msg(`sounds_track_${track.id}`, null, track.description);
        const button = document.createElement('button');
        button.textContent = msg('sounds_music_preview_btn');
        button.setAttribute('aria-label', msg('sounds_music_preview_aria', { title: track.title }));
        button.setAttribute('aria-pressed', 'false');
        button.onclick = () => void play(i);
        const source = document.createElement('a');
        source.href = track.source;
        source.target = '_blank';
        source.rel = 'noreferrer';
        source.textContent = msg('sounds_music_source_link');
        const credit = document.createElement('small');
        credit.textContent = track.credit;
        const license = document.createElement('a');
        license.href = track.licenseUrl;
        license.target = '_blank';
        license.rel = 'noreferrer';
        license.textContent = track.license + msg(
          track.license === 'CC0' ? 'sounds_music_credit_optional' : 'sounds_music_credit_required',
        );
        card.append(title, description, button, source, license, credit);
        root.append(card);
      }
      document.getElementById('music-start').disabled = false;
      document.getElementById('music-next').disabled = false;
    })
    .catch(() => {
      now.textContent = msg('sounds_music_load_error');
    });
  return { stop };
}
