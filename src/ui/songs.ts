import { format, t } from '../i18n/i18n';
import { TrackStore } from '../sounds/trackStore';
import type { Drums } from '../state/drums';
import type { Settings } from '../state/settings';
import { decodeShare, encodeShare } from '../state/shareLink';
import {
  captureSong,
  importedSong,
  loadBook,
  MAX_SONGS,
  moveSong,
  neighbourSong,
  type Song,
  type SongBook,
  saveBook,
  songPatch,
} from '../state/songs';
import type { Store } from '../state/store';
import { orphanTracks } from '../state/track';
import { mountDeleteConfirm } from './deleteConfirm';
import { byId, closeOnBackdropClick } from './dom';
import type { Toast } from './toast';

/** Where shared links point when the page's own address only works on this device. */
const WEB_APP_URL = 'https://metronome-delta-gold.vercel.app/';

export interface Songs {
  /** Adds a song for an imported drum part and loads it; null when the list is full. */
  addImported(
    name: string,
    part: Parameters<typeof importedSong>[3],
  ): { name: string; drums: Drums | undefined; save: (drums: Drums) => void } | null;
  currentName(): string | undefined;
  /** The loaded song's drums, and how to save them. With no song loaded, saving makes one. */
  currentDrums(): {
    name: string;
    drums: Drums | undefined;
    save: (drums: Drums) => void;
  };
}

export function mountSongs({
  store,
  storage,
  toast,
  beforeSongChange,
  openDrums,
  onCurrentChange,
}: {
  store: Store<Settings>;
  storage: Storage | undefined;
  toast: Toast;
  /** Called while the old song is still current. */
  beforeSongChange: () => void;
  openDrums: (name: string, drums: Drums | undefined, save: (drums: Drums) => void) => void;
  /** Another song became current, or none is. */
  onCurrentChange: () => void;
}): Songs {
  let book: SongBook = loadBook(storage);
  const tracks = new TrackStore();
  const dialog = byId<HTMLDialogElement>('songsDialog');
  const importDialog = byId<HTMLDialogElement>('importDialog');
  const nameInput = byId<HTMLInputElement>('songName');
  const list = byId('songList');
  const empty = byId('songsEmpty');
  const shareAll = byId<HTMLButtonElement>('songsShareBtn');
  const shareOut = byId<HTMLInputElement>('shareOut');
  const openButton = byId<HTMLButtonElement>('songsBtn');
  const prevButton = byId<HTMLButtonElement>('songPrevBtn');
  const nextButton = byId<HTMLButtonElement>('songNextBtn');
  // Read once: the source button swaps its icon while it asks for confirmation.
  const trashIcon = byId('practiceDeleteBtn').innerHTML;
  closeOnBackdropClick(dialog);
  closeOnBackdropClick(importDialog);

  const current = (): Song | undefined => book.songs.find((s) => s.id === book.currentId);
  const newId = (): string =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const commit = (next: SongBook, announce = true): void => {
    const switched = next.currentId !== book.currentId;
    if (switched) beforeSongChange();
    book = next;
    saveBook(storage, book);
    render();
    if (switched && announce) onCurrentChange();
  };

  const saveDrums =
    (id: string) =>
    (drums: Drums): void =>
      commit({ ...book, songs: book.songs.map((s) => (s.id === id ? { ...s, drums } : s)) });

  const defaultName = (): string => format('songs.defaultName', { n: book.songs.length + 1 });

  /** For drums written with no song loaded: the first save adds the song, without being asked
   *  for a name. The drums on screen are already these, so the change is not announced. */
  const saveDraft = (name: string): ((drums: Drums) => void) => {
    const id = newId();
    return (drums) => {
      if (book.songs.some((s) => s.id === id)) {
        saveDrums(id)(drums);
      } else if (book.songs.length >= MAX_SONGS) {
        toast(t('songs.full'));
      } else {
        const song = { ...captureSong(store.get(), name, id), drums };
        commit({ songs: [...book.songs, song], currentId: id }, false);
      }
    };
  };

  const load = (song: Song): void => {
    commit({ ...book, currentId: song.id });
    store.set(songPatch(song, store.get()));
  };

  const share = async (songs: readonly Song[]): Promise<void> => {
    const local =
      '__TAURI_INTERNALS__' in window || /^(localhost|127\.|192\.168\.)/.test(location.hostname);
    const base = local ? WEB_APP_URL : `${location.origin}${location.pathname}`;
    const link = `${base}#s=${encodeShare(songs)}`;
    try {
      await navigator.clipboard.writeText(link);
      shareOut.hidden = true;
      toast(t('songs.copied'));
    } catch {
      // No clipboard access: show the link so it can be copied by hand.
      shareOut.hidden = false;
      shareOut.value = link;
      shareOut.select();
    }
  };

  const button = (label: string, text: string, onClick: () => void): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'song-action';
    el.textContent = text;
    el.title = label;
    el.setAttribute('aria-label', label);
    el.addEventListener('click', onClick);
    return el;
  };

  const row = (song: Song, index: number): HTMLLIElement => {
    const item = document.createElement('li');
    item.className = 'song-row';
    item.classList.toggle('is-current', song.id === book.currentId);

    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'song-pick';
    const title = document.createElement('span');
    title.textContent = song.name;
    const meta = document.createElement('small');
    const { polyrhythm: p } = song;
    meta.textContent = `${song.bpm} BPM · ${p.enabled ? `${p.a}:${p.b}` : `${song.beatsPerBar}/${song.beatUnit}`}`;
    pick.append(title, meta);
    pick.addEventListener('click', () => {
      load(song);
      dialog.close();
    });

    const up = button(t('songs.up'), '↑', () =>
      commit({ ...book, songs: moveSong(book.songs, song.id, -1) }),
    );
    up.disabled = index === 0;
    const down = button(t('songs.down'), '↓', () =>
      commit({ ...book, songs: moveSong(book.songs, song.id, 1) }),
    );
    down.disabled = index === book.songs.length - 1;
    const save = button(t('songs.update'), '⟳', () => {
      const updated = {
        ...captureSong(store.get(), song.name, song.id),
        ...(song.drums ? { drums: song.drums } : {}),
      };
      commit({ ...book, songs: book.songs.map((s) => (s.id === song.id ? updated : s)) });
      toast(format('songs.updated', { name: song.name }));
    });
    const send = button(t('songs.share'), '↗', () => void share([song]));
    const drumsButton = button(t('drums.title'), '🥁', () => {
      load(song);
      dialog.close();
      openDrums(song.name, song.drums, saveDrums(song.id));
    });
    drumsButton.classList.toggle('has-drums', !!song.drums);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'practice-icon-btn is-small';
    remove.title = t('songs.delete');
    remove.setAttribute('aria-label', t('songs.delete'));
    remove.innerHTML = trashIcon;
    mountDeleteConfirm(remove, () => {
      const kept = book.songs.filter((s) => s.id !== song.id);
      for (const id of orphanTracks([song], kept)) void tracks.remove(id).catch(() => {});
      commit({ songs: kept, currentId: book.currentId === song.id ? null : book.currentId });
    });

    item.append(pick, drumsButton, up, down, save, send, remove);
    return item;
  };

  function render(): void {
    nameInput.placeholder = t('songs.namePlaceholder');
    list.replaceChildren(...book.songs.map(row));
    empty.hidden = book.songs.length > 0;
    shareAll.hidden = book.songs.length === 0;
    const song = current();
    openButton.textContent = song?.name ?? t('songs.title');
    prevButton.hidden = nextButton.hidden = !song || book.songs.length < 2;
  }

  openButton.addEventListener('click', () => {
    shareOut.hidden = true;
    render();
    dialog.showModal();
  });
  for (const [el, delta] of [
    [prevButton, -1],
    [nextButton, 1],
  ] as const) {
    el.addEventListener('click', () => {
      const song = neighbourSong(book.songs, book.currentId, delta);
      if (song) load(song);
    });
  }

  byId<HTMLFormElement>('songAddForm').addEventListener('submit', (event) => {
    event.preventDefault();
    if (book.songs.length >= MAX_SONGS) {
      toast(t('songs.full'));
      return;
    }
    const name = nameInput.value.trim() || defaultName();
    const song = captureSong(store.get(), name, newId());
    commit({ songs: [...book.songs, song], currentId: song.id });
    nameInput.value = '';
  });
  shareAll.addEventListener('click', () => void share(book.songs));

  // A shared link only ever offers its songs: nothing changes until "Add" is pressed.
  let incoming: Song[] = [];
  const offerShared = (): void => {
    const songs = decodeShare(location.hash);
    if (!location.hash.startsWith('#s=')) return;
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    if (!songs) {
      toast(t('songs.badLink'));
      return;
    }
    incoming = songs;
    byId('importList').replaceChildren(
      ...songs.map((song) => {
        const item = document.createElement('li');
        item.textContent = `${song.name} · ${song.bpm} BPM`;
        return item;
      }),
    );
    if (!importDialog.open) importDialog.showModal();
  };
  byId('importAddBtn').addEventListener('click', () => {
    const added = incoming
      .slice(0, MAX_SONGS - book.songs.length)
      .map((s) => ({ ...s, id: newId() }));
    commit({ ...book, songs: [...book.songs, ...added] });
    importDialog.close();
    toast(format('songs.added', { n: added.length }));
  });
  window.addEventListener('hashchange', offerShared);

  render();
  store.subscribe((s, prev) => {
    if (s.language !== prev.language) render();
  });
  offerShared();
  return {
    addImported: (name, part) => {
      if (book.songs.length >= MAX_SONGS) {
        toast(t('songs.full'));
        return null;
      }
      const song = importedSong(store.get(), name, newId(), part);
      commit({ ...book, songs: [...book.songs, song] });
      load(song);
      return { name: song.name, drums: song.drums, save: saveDrums(song.id) };
    },
    currentName: () => current()?.name,
    currentDrums: () => {
      const song = current();
      if (song) return { name: song.name, drums: song.drums, save: saveDrums(song.id) };
      const name = defaultName();
      return { name, drums: undefined, save: saveDraft(name) };
    },
  };
}
