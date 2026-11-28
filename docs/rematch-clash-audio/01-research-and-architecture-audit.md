# 01 · Riset codebase dan audit arsitektur

> **Status:** rancangan, 2026-11-28. Belum ada kode yang berubah.
>
> - **Yang sudah berjalan hari ini:** semua yang dijelaskan di dokumen ini. Setiap klaim menunjuk file dan baris.
> - **Yang baru dirancang:** Play Again (dokumen 02), clash gaya Jepang (dokumen 03), audio (dokumen 04), urutan pengerjaan (dokumen 05).
> - **Bacaan pertama:** bagian 2, 3.3, 4.3, dan 8. Bagian 7 (referensi library) boleh dilewati sampai fase implementasi.

Keputusan user yang membingkai seluruh rangkaian (2026-11-28): antislop mode DURING, seri tetap hasil akhir, setiap ronde rematch dihitung penuh tanpa batas ronde, dan visual tanpa kanji.

## Kamus kecil

| Istilah | Arti di dokumen ini |
| --- | --- |
| game session | "Ruang" AGS Session tempat duel berlangsung. Template `rps-duel` (wasit backend lokal) atau `rps-duel-ams` (wasit dedicated server AMS). |
| member status | Status setiap pemain di session: JOINED, DISCONNECTED, LEFT, dan seterusnya (bagian 3.2). |
| `statusV2` | Field status member yang lebih baru. Field `status` hanya dipertahankan untuk kompatibilitas. |
| ronde (round) | Satu kali kedua pemain memilih move dan wasit memutuskan. Hari ini satu session hanya punya satu ronde. |
| rematch | Ronde berikutnya melawan pemain yang sama, di session yang sama, tanpa matchmaking. |
| wasit (referee) | Kode yang memutuskan hasil: `createMatchService` di backend (`apps/server`) atau di dedicated server AMS. |
| idempotency key | Kunci yang menjamin efek bernilai (stat, koin, riwayat) terjadi tepat sekali walau dipanggil ulang. |
| freeform notification | Pesan Lobby yang dikirim backend ke satu pemain dengan topic bebas, misalnya `rps_match_resolved`. |
| AudioContext | Objek Web Audio yang memutar semua suara di satu tab. |
| autoplay policy | Aturan browser: suara tidak boleh mulai sebelum pemain berinteraksi dengan halaman. |
| user activation | Tanda bahwa pemain sudah berinteraksi. *Transient* berlaku sesaat setelah input, *sticky* berlaku sampai halaman ditutup. |
| beat | Satu ketukan presentasi yang diputar Visual Sequencer (ADR 010), misalnya "kartu terbuka". |
| hit-stop | Jeda beku singkat (sekitar 100 ms) tepat saat benturan, supaya pukulan terasa berat. |

## 1. Tiga fitur di atas tiga zona kepercayaan

Intinya: rematch menyentuh ketiga zona, sedangkan clash dan audio hanya hidup di client.

| Fitur | Zona 1 · game client (`apps/client`) | Zona 2 · backend / DS (`apps/server`) | Zona 3 · AGS |
| --- | --- | --- | --- |
| Play Again | Meminta rematch, menampilkan state tombol, membaca ulang setelah notifikasi | Memutuskan kapan ronde baru dimulai; menghitung stat dan koin per ronde | Session: siapa masih di session dan siapa terputus; Lobby: mengantar notifikasi |
| Clash | Memainkan koreografi dari hasil yang sudah diputuskan | Tidak berubah (hasil tetap dari wasit) | Tidak berubah |
| Audio | Memutar SFX dan BGM, menyimpan pengaturan di browser | Tidak berubah | Tidak berubah |

Aturan emas proyek tetap berlaku: **client meminta, server dan AGS memutuskan**. Untuk rematch artinya client hanya boleh *meminta* ronde baru. Wasit yang memutuskan ronde dimulai, dan AGS Session yang menjadi sumber kebenaran apakah lawan masih ada.

## 2. Alur match hari ini, langkah demi langkah

Intinya: satu game session berisi tepat satu ronde. Setelah hasil keluar, satu-satunya jalan bermain lagi adalah keluar dari session dan antre ulang.

Contoh nyata: A adalah test user 1, B adalah test user 2. ID session di bawah fiktif.

| # | Aktor | Aksi (kode) | Request dan response | State setelahnya |
| --- | --- | --- | --- | --- |
| 1 | A | Klik "Find a Quick Match" → `quickMatch()` (`match/matchStore.ts:298`) → `createTicket('rps-quick')` (`ags/matchmaking.ts:14`) | `POST /match2/v1/namespaces/{namespace}/match-tickets` → `matchTicketID` | A `queueing` |
| 2 | B | Sama seperti A | Ticket kedua di pool `rps-quick` | B `queueing` |
| 3 | AGS | Matchmaking memasangkan A dan B, membuat session `rps-duel` dengan Auto Join | Notifikasi Lobby `messageSessionNotif`, atau poll `ticketStatus` setiap 3 s | Keduanya JOINED; client `matched` lalu `in_session` (`enterDuel`, `matchStore.ts:150-158`) |
| 4 | A | Pilih rock → `playMove('rock')` (`matchStore.ts:318`) | `POST /api/matches/5c1e…9a0d/moves {"move":"rock"}` → `{"status":"waiting","youMoved":true,"opponentMoved":false,"result":null}` | A "Waiting for your opponent" |
| 5 | B | Poll `GET /api/matches/5c1e…9a0d` | `opponentMoved: true`, tanpa isi move A | B "Your opponent has chosen. Your turn." |
| 6 | B | Pilih scissors | Wasit memutuskan: `{"sessionId":"5c1e…9a0d","moves":{"A":"rock","B":"scissors"},"winnerUserId":"A",...}` | Hasil tersimpan di memori backend |
| 7 | Backend | `onResolved` → `createAfterMatch` (`services/afterMatch.ts:21-40`) | Notifikasi `rps_match_resolved {"sessionId":"5c1e…9a0d"}` ke A dan B, telemetry, `rps-matches` +1 untuk keduanya, `rps-wins` +1 dan +10 RPSC untuk A | Stat, riwayat, dan wallet di AGS berubah |
| 8 | A dan B | `MATCH_RESOLVED` | `GET /api/matches/5c1e…9a0d` → `status: "resolved"` | `resolved`, `VerdictCard` tampil |
| 9 | A | Klik "Find a Quick Match" lagi | `quickMatch()` lebih dulu memanggil `leaveGameSession` (`matchStore.ts:301`) | A keluar dari session, antre ulang |

Private Duel memakai jalur lain untuk langkah 1 sampai 3: party leader memanggil `createPrivateDuel` (`ags/session.ts:103-108`), lawan menerima undangan dari tray global, lalu langkah 4 sampai 9 sama persis.

## 3. Lifecycle session dan socket

### 3.1 Lobby: satu socket, satu dispatcher

Intinya: semua notifikasi masuk lewat satu WebSocket, di-decode sekali, lalu dianggap sinyal "ada yang berubah".

- `ags/lobby.ts:103` membuka satu `Lobby.WebSocket(sdk)` per tab. Putus koneksi memicu reconnect dengan backoff (`backoffDelayMs`, `ags/lobbyProtocol.ts:112-115`) dan resync daftar teman.
- Client mem-parse frame mentah karena `@accelbyte/sdk-lobby` 5.2.9 tidak cocok dengan protokol live (ADR 002).
- Dua tipe frame membawa notifikasi: `messageNotif` (freeform dari backend kita) dan `messageSessionNotif` (event Session v2). Payload base64 di-decode di satu tempat (`ags/lobby.ts:284-296`).
- `match/matchStore.ts:263-273` menangani notifikasi: topic `rps_match_resolved` memicu pembacaan hasil, dan topic yang cocok dengan `/party|session|match|ticket|dsstatus/i` memicu `refreshFromAgs()` dan `checkProgress()`. Urutan dan duplikat tidak penting, karena client selalu membaca ulang sumber kebenaran.

### 3.2 Status member menurut AGS

Intinya: AGS sudah membedakan "terputus sebentar" dari "sudah pergi". Rematch harus memakai pembedaan ini.

Sumbernya docstring `@accelbyte/sdk-session` 5.3.7 yang terpasang (`apps/client/node_modules/@accelbyte/sdk-session/dist/all-query-imports.d.ts`, deskripsi endpoint create game session):

| Status | Kapan terjadi | Kursi dipesan? | Aktif? |
| --- | --- | --- | --- |
| INVITED | Diundang, belum menjawab | ya | tidak |
| JOINED | Sudah masuk (Auto Join, undangan diterima, join langsung) | ya | ya |
| DISCONNECTED | Lobby WebSocket pemain putus. `members.previousStatus` menyimpan status sebelumnya | ya | tidak |
| CONNECTED | Tersambung lagi dalam `inactiveTimeout` setelah DISCONNECTED (kalau sebelumnya JOINED) | ya | ya |
| DROPPED | `inactiveTimeout` habis dan pemain tidak kembali | tidak | tidak |
| LEFT | Pemain keluar sendiri | tidak | tidak |
| KICKED, REJECTED, TIMEOUT, CANCELLED | Dikeluarkan, menolak undangan, undangan habis, undangan dibatalkan | tidak | tidak |
| TERMINATED | Game session diakhiri dedicated server | tidak | tidak |

Tiga hal penting dari docstring yang sama:

- "Session relies on lobby to consider player's connection health". Jadi status koneksi lawan datang gratis dari AGS, tanpa heartbeat buatan sendiri.
- SDK menyarankan `statusV2`: "we encourage to just rely on statusV2 for the more updated statuses". Kode hari ini membaca `status` di client (`ags/session.ts:56`) dan di server (`apps/server/src/ags/agsClient.ts:54-57`).
- Template `rps-duel`: Auto Join, invite timeout 60 s, inactive timeout 60 s (`docs/admin-portal-checklist.md:21`). Artinya lawan yang menutup tab berstatus DISCONNECTED selama 60 detik, lalu DROPPED.

Dokumentasi AGS menambah daftar notifikasi yang dikirim lewat Lobby: `OnSessionInvited`, `OnSessionJoined`, `OnSessionKicked`, `OnSessionEnded`, `OnSessionMembersChanged` ("player has connected or disconnected"), `OnSessionDataChanged`, dan `dsNotif`. Semuanya sudah cocok dengan regex di bagian 3.1, jadi tidak perlu subscription baru.

### 3.3 Deteksi keluar dan putus hari ini

Intinya: layar hasil saat ini "buta". Setelah ronde selesai, client berhenti mendengarkan perubahan session.

- `opponentStatus()` (`panels/arena.ts:32-40`) memetakan member lawan ke `present`, `invited`, `left`, atau `waiting`. Status apa pun yang bukan aktif dan bukan INVITED dianggap `left`. Probe Fase 1 membuktikan field `status` (v1) langsung menjadi LEFT saat lawan hanya terputus, jadi layar hari ini menyebut lawan "left" padahal kursinya masih dipesan 60 detik (bagian 7.2).
- `refreshFromAgs()` hanya membaca ulang duel saat `in_session` (`match/matchStore.ts:254`). Polling hanya jalan saat `queueing`, `matched`, dan `in_session` (`matchStore.ts:108`). Begitu `resolved`, notifikasi `OnSessionMembersChanged` tidak mengubah apa pun di layar.
- Notice "X left the match. Leave it to play again." hanya muncul saat `in_session` (`panels/MatchPanel.tsx:100-102`).
- Pola yang bisa dipakai ulang: tab yang ditutup saat antre memanggil `cancelTicketOnUnload` lewat `fetch(..., { keepalive: true })` dengan token (`ags/matchmaking.ts:27-34`).
- Saat sign in, `adoptActiveDuel()` meninggalkan duel yang menurut wasit sudah selesai (`matchStore.ts:161-184`). Dengan ronde, "selesai" harus dinilai dari ronde terakhir.

## 4. Resolusi match dan idempotensi

### 4.1 Wasit

Intinya: wasit menyimpan satu entri per session dan memutuskan tepat sekali.

- `createMatchService` (`apps/server/src/services/match.ts:43-121`) menyimpan `Map<sessionId, MatchEntry>`. Isinya move kedua pemain, skin yang lolos cek, waktu move pertama, dan hasil.
- `assertMember` (`match.ts:53-61`) membaca game session dengan token server, lalu menolak template selain duel (`not_a_duel`) dan pemain yang tidak aktif (`not_a_member`).
- Bagian atomik ada di `match.ts:102-112`: "No await from here on". Dua request tidak bisa menyelip di antara cek dan tulis. Pola ini dipakai ulang untuk handshake rematch.
- Response di-allowlist oleh JSON schema (`routes/matches.ts:14-36`), dan body move memakai `additionalProperties: false` (`routes/matches.ts:52-58`).

### 4.2 Efek setelah match

`createAfterMatch` (`services/afterMatch.ts`) menjalankan tiga efek sekali per match: notifikasi `rps_match_resolved` ke kedua pemain, telemetry `rps_match_resolved` (`schema_version` 1, `packages/shared/src/telemetry-events.ts:2`), lalu `progression.apply` yang diteruskan ke `economy.rewardWinner`.

### 4.3 Tiga tempat yang memakai `sessionId` sebagai kunci (G-2)

Intinya: kalau ronde 2 dibuka begitu saja di session yang sama, ronde itu tidak akan pernah dihitung.

| Tempat | Kode | Akibat untuk ronde 2 |
| --- | --- | --- |
| Entri wasit | `services/match.ts:103-108` | Move ronde 2 ditolak `409 match_resolved` |
| Guard stat dan riwayat | `services/progression.ts:52-57` (`applied` Set, dedupe `rps-history` per `sessionId`) | `rps-matches`, `rps-wins`, dan riwayat tidak bertambah |
| Guard koin | `services/economy.ts:14,28` (`rewarded` Set) | Pemenang tidak dibayar |

Timeline kegagalan kalau hanya cek 409 yang dilepas:

1. Ronde 2 selesai: A menang lagi.
2. `progression.apply` melihat `applied.has("5c1e…9a0d")` bernilai true, jadi langsung `return []`.
3. Backend di-restart, Set kosong lagi. `rps-history` A sudah berisi entri `sessionId: "5c1e…9a0d"`, jadi `pending` tetap kosong.
4. Hasil akhirnya: stat dan koin ronde 2 hilang secara diam-diam. Karena itu kunci harus menjadi pasangan `(sessionId, round)` (dokumen 02 bagian 4).

### 4.4 Dedicated server AMS (ADR 007)

- `ds/lifecycle.ts:1-6`: "one dedicated server, one match". Fasenya `starting → ready → in_session → resolved`, lalu exit 0 setelah `resultGraceMs` 60 s (`ds/lifecycle.ts:39`).
- DS memakai `createMatchService` yang sama dengan backend (`ds/main.ts:57-72`). Perubahan wasit otomatis berlaku di DS, tetapi lifecycle-nya tetap mengakhiri server setelah satu ronde.
- CORS DS hanya mengizinkan `GET, POST` (`plugins/cors.ts:16`). Endpoint baru sebaiknya memakai POST supaya CORS tidak perlu diubah.

### 4.5 State client yang terikat ke `sessionId`

- `dispatchMatch` mengosongkan `myMove` dan `opponentMoved` hanya saat `sessionId` berganti (`match/matchStore.ts:102-103`).
- `state/player.ts:52-58` menyimpan `lastResolved` per `sessionId`, dan `reward` di `state/playerStore.ts` membawa `sessionId`. Ronde 2 di session yang sama tidak akan memicu pembacaan ulang koin.
- `VerdictCard` tidak punya `key` per ronde (`panels/MatchPanel.tsx:367-418`). Tanpa key, kartu ronde 1 dan atribut `[data-role="opponent-move"]` bisa tertinggal saat ronde 2 dimulai, dan uji kebocoran akan menganggapnya bocor.

## 5. UI stack hari ini

### 5.1 Versi dan library

| Paket | Versi terpasang | Catatan |
| --- | --- | --- |
| react / react-dom | 19.3.1 | `useSyncExternalStore` untuk semua store; StrictMode aktif di dev (`main.tsx`) |
| vite | 8.3.8 | Dev server :5173, proxy `/api` |
| typescript | 7.0.2 | `strict` |
| vitest | 5.x | Tes client, server, shared |
| library animasi | tidak ada | ADR 010 menolak Framer Motion; gerak memakai CSS `steps()` + Visual Sequencer |
| library audio | tidak ada | Belum ada suara sama sekali |
| canvas | tidak dipakai | Semua grafis adalah SVG pixel dari data sprite |

### 5.2 Motion

- Token durasi di `styles/tokens.css:76-89`: `--dur-tap` 80, `--dur-beat` 240, `--dur-flip` 320, `--dur-travel` 480, `--dur-banner` 900, `--dur-hold` 600, `--stagger` 60, `--shake-amp` 3px, `--shake-dur` 240ms, easing `steps(4, end)` dan `steps(8, end)`.
- Blok `prefers-reduced-motion: reduce` (`tokens.css:92-104`) membuat semuanya 0 kecuali hold 300 ms.
- `lib/motion.ts` membaca token yang sama dan menurunkan mode `normal`, `reduced`, atau `instant` (`?motion=instant`).
- `components/game/sequencer.ts` adalah antrean beat generik. `table/tableSequencer.ts` adalah contoh pemakaiannya di level modul: ia mengikuti store, mengubah perubahan menjadi beat, dan tidak pernah menulis ke store.
- Clash duel klasik F6 (`styles/game.css:575-598`) hanya mengatur urutan muncul: kedua sprite flip, VS, stempel, lalu baris hadiah, sekitar 1,2 detik. Tidak ada gerak menyerang, benturan, atau efek per hasil.

### 5.3 Aturan gerak yang relevan (`.claude/rules/ui-design.md` §4a)

- Boleh: banner fase, flip kartu, chip mengalir, spotlight, stagger, shake untuk vonis call (maksimal satu per hand), dan stempel verdict.
- Dilarang (`ui-design.md:136-142`): loop tanpa akhir, kedip lebih dari 3 kali per detik dan kilatan layar penuh, parallax, gerak di shell, gerak pada Action Bar selain umpan balik tekan, dan shake di luar vonis call.
- Anggaran (`ui-design.md:143`): sekuens reveal paling lama 4 detik sebelum kontrol aktif, dan tombol "Skip" tersedia selama sekuens yang memblokir.

Permintaan "screen shake terukur" dan "impact flash" untuk clash bertabrakan dengan dua larangan di atas. Dokumen 03 bagian 2 mengusulkan amandemen yang tetap menjaga alasan larangannya (fotosensitivitas dan fokus).

### 5.4 Pixel art

- Sprite adalah data `rows` (satu karakter per pixel) di `components/pixel-art/sprites.ts`, dirender `PixelSprite` menjadi SVG `crispEdges` dengan skala bilangan bulat.
- Empat peran warna (`o`, `f`, `s`, `h`) dibaca dari token material. State berupa palette swap lewat kelas CSS (`px-lose` untuk move yang kalah).
- Sprite yang ada: ROCK, PAPER, SCISSORS (16×16), tiga skin bergambar sendiri (GEODE, PLANE, CLAW), ikon layar, COIN, TROPHY, sinyal, ENVELOPE, ikon platform, CHIP, CARD_BACK, LOCK. Tidak ada sprite VS; "VS" adalah teks Press Start 2P.
- R-23 dan `ui-design.md` §5: sprite baru disetujui user lewat galeri dev `#__ui` sebelum dipakai di app.

### 5.5 Shell, tray, dan Debug Drawer

- Status bar sticky dengan tinggi maksimal 56 px di ponsel (`styles/shell.css:6`). Di bawah 600 px gap-nya 8 px dan padding 12 px (`shell.css:319-322`), dan sudah cukup padat.
- Tray undangan global (`shell/InviteTray.tsx`) menampilkan hitung mundur di luar live region. Setiap baris membawa `[data-session-id]`, dan `e2e-duel` memilih baris undangan dengan selector itu (`scripts/e2e-duel.mjs:20`).
- Debug Drawer gameplay selalu ter-mount dengan `hidden`, sehingga E2E bisa membaca score-row lewat `textContent`.
- Layar tidak pernah di-unmount (`shell/AppShell.tsx`). Arena yang tidak aktif hanya diberi `hidden`, dan elemen `hidden` tidak menjalankan animasi CSS.

### 5.6 Copy yang sudah ada

- UI berbahasa Inggris, sentence case, tanpa em dash dan emoji, dan CTA menyebut aksinya (`ui-design.md` §8).
- String yang dipakai ulang: "Find a Quick Match", "Leave the match", dan subline `resolved` "Play again, or leave the match to free your seat." (`MatchPanel.tsx:193`).
- `UX_AUDIT.md` UX-13 (baris 291-293 dan 508) sudah mencatat "Setelah Private Duel juga tidak ada rematch" dengan saran "sediakan 'Play again' untuk mode yang sama".

## 6. Batasan E2E

Intinya: E2E proyek ini ketat terhadap console warning dan membaca DOM sejak frame pertama. Ketiga fitur harus dirancang mengikuti itu.

- **Driver:** `scripts/lib/cdp.mjs` tanpa dependency npm. Setiap pemain punya headless Chrome dengan profil sekali pakai (`launchChrome`, baris 20-110).
- **Klik adalah input sungguhan:** `click()` mengirim `Input.dispatchMouseEvent` (`cdp.mjs:207-222`). Browser menganggapnya trusted, jadi user activation tersedia untuk membuka AudioContext.
- **Warning dihitung gagal:** `problems` mengumpulkan console error dan warning, Log error dan warning, exception, dan load yang gagal (`cdp.mjs:156-165`). `reportConsole` gagal kalau ada satu saja di luar daftar 404 yang diharapkan (`scripts/lib/e2e.mjs:102-105`). Peringatan autoplay Chrome cukup untuk menggagalkan semua skrip E2E.
- **Kontrak DOM yang harus bertahan** (`ui-design.md` §10):
  - `.verdict` berisi "You win", "You lose", atau "Draw";
  - `[data-role="opponent-move"][data-skin]` dan caption `.verdict__move` ter-render sejak frame pertama `resolved`;
  - uji kebocoran membaca `[data-role="match-status"]` dan `[data-role="opponent-move"]` sebelum resolve (`e2e.mjs:143-162`);
  - `e2e-skins` menganggap `data-skin` yang tidak kosong sebelum resolve sebagai kebocoran;
  - score-row "Opponent" dan "Game session" dibaca `bothInSession` (`e2e.mjs:124-141`).
- **Mode motion di E2E:** `launchChrome({ reducedMotion })`, `?motion=instant`, dan `waitBeatsIdle` untuk meja.
- **Akun:** satu koneksi Lobby per akun (kode 4041). Duel memakai test user 1 dan 2, sedangkan probe dan audio memakai test user 3.
- **Biaya:** `e2e-ams --cloud` butuh fleet AMS yang berbiaya, dan `e2e-table` butuh app Extend dan NoSQL. Rangkaian ini tidak bergantung pada keduanya, kecuali fase AMS opsional.
- **`pnpm play`:** dua jendela Chrome terlihat dengan profil terpisah (`scripts/play-two.mjs:166-181`). Begitu ada BGM, dua BGM akan berbunyi tidak sinkron di mesin yang sama.
- **Jebakan HMR:** mengedit file app saat E2E berjalan membuat Vite me-reload halaman, dan reload berarti sign out.

## 7. Referensi library dan API

### 7.1 Fakta terverifikasi yang dipakai rancangan

| Topik | Versi / sumber | Fakta yang dipakai | Dipakai di |
| --- | --- | --- | --- |
| AGS Session v2 | `@accelbyte/sdk-session` 5.3.7, docstring `.d.ts` | Daftar status (bagian 3.2), saran `statusV2`, `previousStatus`, `inactiveTimeout`, Lobby sebagai indikator koneksi | 02 §3, §6 |
| Notifikasi Session | [AGS docs: integrating matchmaking](https://docs.accelbyte.io/gaming-services/modules/multiplayer/matchmaking/integrating-matchmaking/) | `OnSessionMembersChanged` terkirim saat member berubah, tersambung, atau terputus; `OnSessionEnded` | 02 §6 |
| Session attributes | [AGS docs: game session attributes](https://docs.accelbyte.io/gaming-services/modules/multiplayer/session/integrate-game-session-attribute/) | Semua member dan DS boleh menulis; update ditolak kalau versinya tidak sama | 02 §3 (alternatif yang ditolak) |
| Template session | [AGS docs: configure session templates](https://docs.accelbyte.io/gaming-services/modules/multiplayer/session/configure-session-templates/) | Arti inactive timeout dan Auto Leave Session | 02 §8 |
| Autoplay Web Audio | [Chrome: autoplay policy](https://developer.chrome.com/blog/autoplay), [Chrome: Web Audio and games](https://developer.chrome.com/blog/web-audio-autoplay) | Context yang dibuat sebelum gesture mulai `suspended` dan butuh `resume()` setelah gesture; flag `--autoplay-policy=no-user-gesture-required` | 04 §3 |
| Praktik Web Audio | [MDN: Web Audio best practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices) | Buat atau resume context dari dalam user gesture; jadwalkan perubahan lewat method `AudioParam` | 04 §3 |
| State context | [MDN: BaseAudioContext.state](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/state) | `closed`, `interrupted`, `running`, `suspended`; `interrupted` contohnya di iOS Safari | 04 §3 |
| User activation | [MDN: user activation](https://developer.mozilla.org/en-US/docs/Web/Security/User_activation) | Event pemicu: `keydown` (kecuali Esc), `mousedown`, `pointerdown` dengan mouse, `pointerup` selain mouse, `touchend`; autoplay Web Audio memakai sticky activation | 04 §3 |
| Ducking | [MDN: cancelAndHoldAtTime](https://developer.mozilla.org/en-US/docs/Web/API/AudioParam/cancelAndHoldAtTime) | Ketersediaan terbatas, jadi tidak dipakai | 04 §5 |
| Kebijakan autoplay | [MDN: getAutoplayPolicy](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/getAutoplayPolicy) | Experimental; nilai `allowed`, `allowed-muted`, `disallowed`; hanya dipakai bila tersedia | 04 §3 |
| Render offline | [MDN: OfflineAudioContext](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioContext) | Merender "as fast as it can" ke `AudioBuffer` | 04 §2 (pembanding) |
| Aset Vite | Vite 8.3.8, [Static asset handling](https://vite.dev/guide/assets) | Import `?url` menghasilkan nama ber-hash; file di `public/` disalin apa adanya tanpa hash | 04 §2 |
| HMR Vite | [HMR API](https://vite.dev/guide/api-hmr) | `import.meta.hot.dispose` untuk membersihkan efek samping modul lama; `hot.data`; guard `if (import.meta.hot)` | 04 §3 |
| StrictMode | React 19.3.1, [StrictMode](https://react.dev/reference/react/StrictMode) | Di dev, setiap Effect menjalankan siklus setup dan cleanup tambahan | 03 §4, 04 §3 |
| Popover | [MDN: Popover API](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API); `@types/react` 19.3.0 punya `popover`, `popoverTarget`, `onToggle` | Non-modal, top layer, Baseline 2025 | 04 §7 |
| Audit animasi | [MDN: getAnimations](https://developer.mozilla.org/en-US/docs/Web/API/Document/getAnimations) | Mencakup CSS animation, CSS transition, dan Web Animations | 03 §10 |
| Batas kilatan | [WCAG 2.2: three flashes or below threshold](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) | Tidak lebih dari 3 kilatan per detik | 03 §2 |

### 7.2 Yang masih `VERIFY` (dibuktikan di fase implementasi)

| Asumsi | Cara membuktikan | Fase |
| --- | --- | --- |
| ~~Field `status` (v1) ikut menjadi DISCONNECTED saat Lobby lawan putus, atau hanya `statusV2`~~ **Terjawab 2026-11-28:** tab B ditutup → 5 s dan 20 s: `status` LEFT, `statusV2` DISCONNECTED, `previousStatus` CONNECTED; 70 s: `statusV2` DROPPED. Hanya `statusV2` yang membedakan terputus dari pergi | probe CDP + `ags-call.mjs --as user:1` | 1 (selesai) |
| Nama topic `messageSessionNotif` untuk perubahan member game session di environment ini | Amati layar Log saat lawan keluar dan terputus | 3 |
| ~~Teks peringatan Chrome saat AudioContext dibuat sebelum gesture, dan apakah terekam sebagai `Log.entryAdded` warning~~ **Terjawab 2026-11-28:** membuat context saja tidak memicu warning (state `suspended`). `start()` atau `resume()` sebelum gesture mencatat `log.warning` "The AudioContext was not allowed to start. It must be resumed (or created) after a user gesture on the page.", dan `page.problems` menangkapnya | Probe headless tanpa klik, baca `page.problems` | 8 (selesai) |
| ~~Headless Chrome di mesin ini punya output audio, dan `--mute-audio` tetap membiarkan context `running`~~ **Terjawab 2026-11-28:** dengan `--mute-audio`, context berstatus `running` setelah klik CDP pertama, dan `e2e-audio` lulus | `e2e-audio` | 8 (selesai) |
| ~~Nilai flag `--autoplay-policy=document-user-activation-required` meniru default desktop~~ **Terjawab 2026-11-28:** tidak perlu. Headless tanpa flag sudah menahan context sebelum gesture (`suspended`), dan klik CDP membuatnya `running`; hasilnya sama dengan flag. `navigator.getAutoplayPolicy` tidak tersedia | Probe dengan dan tanpa flag | 8 (selesai) |
| `fetch(..., { keepalive: true })` lintas origin dengan preflight (untuk DS AMS) | Probe saat fase AMS | 4 |

### 7.3 Yang tidak tersedia di sesi riset ini

- Context7 MCP tidak terpasang. Sebagai gantinya, dokumentasi dibaca dari situs resmi (tabel 7.1) dan dari `.d.ts` paket yang terpasang di `node_modules`.
- AGS CLI belum login (`ags auth status` meminta `ags auth login`). Konfigurasi template live (misalnya `manualRejoin` dan `autoLeaveSession`) belum dibaca; nilainya diambil dari checklist Admin Portal dan dibuktikan di Fase 1.

## 8. Ringkasan gap

| # | Gap | Bukti | Ditangani di |
| --- | --- | --- | --- |
| G-1 | Wasit hanya mengenal satu ronde per session | `services/match.ts:102-108` | 02 §4-5, Fase 1-2 |
| G-2 | Kunci idempotensi `sessionId` di tiga tempat | bagian 4.3 | 02 §4, Fase 1 |
| G-3 | Client tanpa ronde dan buta setelah `resolved` | bagian 3.3 dan 4.5 | 02 §6, Fase 3 |
| G-4 | `status` dibaca padahal SDK meminta `statusV2`; set status aktif ditulis dua kali | `ags/session.ts:32,56`, `agsClient.ts:54-57`, `services/match.ts:10` | 02 §3, Fase 1 |
| G-5 | DS AMS keluar setelah satu ronde | `ds/lifecycle.ts:39` | 02 §9, Fase 4 (opsional) |
| G-6 | Clash hanya urutan muncul; aturan melarang shake dan kilatan | bagian 5.2-5.3 | 03, Fase 5-7 |
| G-7 | Peringatan autoplay menggagalkan E2E | bagian 6 | 04 §3 dan §9, Fase 8 |
| G-8 | `[data-session-id]` di tray sudah dipakai `e2e-duel` | `shell/InviteTray.tsx:58` | 02 §7, Fase 3 |
| G-9 | `pnpm play` akan memutar dua BGM | `scripts/play-two.mjs:166-181` | 04 §3, Fase 8 |
