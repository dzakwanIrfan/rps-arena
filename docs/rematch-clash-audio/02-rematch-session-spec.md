# 02 · Spesifikasi Play Again: rematch di game session yang sama

> **Status:** rancangan, 2026-11-28. Belum ada kode. Rancangan ini menunggu persetujuan user sebelum Fase 1.
>
> - **Hari ini:** satu game session berisi satu ronde. Bermain lagi berarti keluar dari session dan antre ulang (dokumen 01 bagian 2).
> - **Rancangan:** ronde berikutnya dimulai di session yang sama begitu kedua pemain setuju. Wasit memutuskan, AGS Session melaporkan siapa masih ada.
> - **Bacaan pertama:** bagian 1, 3, 7.1, dan 8.2. Bagian 6 dan 9 bisa dibaca saat Fase 2 dan 3.
> - **Keputusan user yang berlaku:** setiap ronde rematch adalah match penuh tanpa batas ronde; seri tetap hasil akhir, dan jalan "lempar ulang" setelah seri adalah Play again.

## Kamus kecil

| Istilah | Arti |
| --- | --- |
| ronde (`round`) | Nomor ronde di satu session, mulai dari 1. Disimpan wasit. |
| tawaran (offer) | Permintaan rematch yang sedang menunggu jawaban lawan, berlaku 15 detik. |
| `intent` | Isi request rematch: `request` (aku mau main lagi, atau aku terima) atau `withdraw` (batal, atau tolak). |
| presence | Ringkasan status member dari AGS: `active`, `disconnected`, `invited`, atau `gone`. |
| keepalive request | `fetch` dengan `keepalive: true`, yang tetap terkirim walau tab sedang ditutup. |
| `matchKey` | Kunci idempotensi `"<sessionId>#<round>"`, misalnya `"5c1e…9a0d#2"`. |

ID session `5c1e…9a0d` di dokumen ini fiktif. A adalah test user 1 (nama tampil "RPS Tester 1"), B adalah test user 2 ("RPS Tester 2").

## 1. Skenario: satu rematch dari awal sampai akhir

Intinya: A meminta, B menerima, wasit memulai ronde 2 di session yang sama, dan ronde 2 dihitung seperti match biasa.

| Waktu | Aktor | Aksi | Request dan response | Layar setelahnya |
| --- | --- | --- | --- | --- |
| 0,0 s | wasit | Ronde 1 selesai: A rock, B scissors | Hasil `{ "round": 1, "winnerUserId": "A", ... }` | Keduanya melihat "You win" / "You lose", tombol "Play again" aktif |
| 3,2 s | A | Klik "Play again" | `POST /api/matches/5c1e…9a0d/rematch {"round":1,"intent":"request"}`. Wasit membaca session (A dan B JOINED), membuka tawaran untuk ronde 2, dan membalas `rematch: {"state":"offered_by_you","forRound":2,"expiresInMs":15000,"ended":null}` | A: "Waiting for RPS Tester 2 to accept." dengan hitung mundur 0:15 dan tombol "Cancel rematch" |
| 3,2 s | wasit | Memberi tahu B | Lobby freeform `rps_rematch_update {"sessionId":"5c1e…9a0d","round":1}` ke B | |
| 3,4 s | B | Notifikasi masuk, client membaca ulang | `GET /api/matches/5c1e…9a0d` → `rematch.state: "offered_by_them"`, `expiresInMs: 14800` | B: "RPS Tester 1 wants a rematch." dengan "Accept rematch" dan "Decline", plus chime rin |
| 7,1 s | B | Klik "Accept rematch" | `POST …/rematch {"round":1,"intent":"request"}`. Kedua pemain sudah meminta, jadi wasit menaikkan ronde menjadi 2 dan membalas `round: 2, status: "waiting"` | B: "Round 2. Choose your move." |
| 7,1 s | wasit | Memberi tahu keduanya, telemetry | `rps_rematch_update {"round":2}` ke A dan B; event `rps_rematch {"outcome":"started","waitedMs":3900}` | |
| 7,3 s | A | Notifikasi masuk, client membaca ulang | `GET` → `round: 2` → event client `ROUND_STARTED` | A: "Round 2. Choose your move." |
| 12 s | A dan B | A paper, B scissors | Move membawa `round: 2`. Wasit memutuskan B menang | Clash ronde 2 |
| 12 s | backend | Efek ronde 2 dengan kunci `5c1e…9a0d#2` | `rps-matches` +1 untuk keduanya, `rps-wins` +1 dan +10 RPSC untuk B, `rps-history` mendapat `{ "sessionId": "5c1e…9a0d", "round": 2, ... }` | |

## 2. Kalau hanya layarnya yang di-reset

Intinya: tombol yang hanya mengosongkan layar akan gagal di tiga tempat sekaligus.

1. Move ronde 2 ditolak `409 match_resolved`, karena wasit menyimpan satu entri per session (`services/match.ts:108`).
2. Kalau cek 409 dilepas, stat dan koin ronde 2 hilang diam-diam, karena tiga guard memakai `sessionId` sebagai kunci (dokumen 01 bagian 4.3).
3. Kalau B menutup tab, A menunggu tanpa akhir. Hari ini layar `resolved` tidak membaca ulang session dan polling sudah berhenti (dokumen 01 bagian 3.3).

## 3. Keputusan arsitektur

### 3.1 Ronde baru di session yang sama, diputuskan wasit

Intinya: wasit menyimpan nomor ronde dan tawaran; AGS tetap sumber kebenaran tentang siapa ada di session.

- Nomor ronde dan tawaran rematch hidup di `createMatchService` (`apps/server/src/services/match.ts`). Service ini dipakai backend lokal maupun dedicated server AMS, sehingga logikanya hanya ditulis sekali.
- Setiap request rematch membaca game session lewat `ags.getGameSession` dengan token server, cara yang sama dengan `assertMember` hari ini. Wasit tidak mempercayai klaim client bahwa lawan "masih ada".
- Client tidak pernah menulis state rematch ke AGS. Client hanya mengirim `intent`, lalu membaca jawaban wasit.

### 3.2 Satu helper presence untuk client dan server

Status aktif ditulis dua kali hari ini (`services/match.ts:10` dan `ags/session.ts:32`), dan keduanya membaca `status`, bukan `statusV2` (G-4). Rancangan: satu modul baru `packages/shared/src/session-status.ts`.

```ts
// AGS: Session v2 member status. statusV2 is the current field; status stays for backward compatibility.
export type Presence = 'active' | 'disconnected' | 'invited' | 'gone';

export function presenceOf(member: { status: string; statusV2?: string | null }): Presence;
```

| Presence | Status AGS (`statusV2 ?? status`) | Boleh mengirim move? | Boleh menjadi lawan rematch? |
| --- | --- | --- | --- |
| `active` | JOINED, CONNECTED | ya | ya |
| `disconnected` | DISCONNECTED | ya: kursinya masih dipesan, dan request HTTP-nya membuktikan pemain masih ada | belum: tawaran ditahan sampai ia kembali |
| `invited` | INVITED | tidak | tidak |
| `gone` | LEFT, DROPPED, KICKED, REJECTED, TIMEOUT, CANCELLED, TERMINATED, atau status lain | tidak | tidak |

Bagian "boleh mengirim move" adalah perubahan perilaku kecil. Hari ini pemain yang Lobby-nya putus mungkin ditolak `not_a_member`, tergantung isi `status` v1. Fase 1 membuktikan perilaku live dulu (dokumen 01 bagian 7.2).

### 3.3 Alternatif yang ditolak

| Alternatif | Kenapa ditolak |
| --- | --- |
| Menyimpan tawaran di session attributes | Semua member boleh menulis attributes (dokumen 01 bagian 7.1). Itu berarti state alur yang memulai ronde bernilai ditulis client, dan wasit tetap harus memvalidasinya. Backend juga tidak menerima notifikasi session, dan setiap tulis butuh retry saat versinya bentrok. |
| Membuat session baru per rematch (jalur Private Duel) | Melanggar syarat "di session yang sama". Undangan baru juga berarti 60 detik timeout undangan dan klaim DS baru untuk AMS. |
| Hanya di client | Stat, koin, dan riwayat tidak bisa dibuat idempotent tanpa wasit. |
| Heartbeat buatan sendiri | AGS sudah mengubah status member menjadi DISCONNECTED saat Lobby putus, jadi heartbeat hanya menduplikasi sumber kebenaran. |

### 3.4 Tanpa permission baru, tanpa perubahan Admin Portal

- Wasit hanya memakai dua kemampuan yang sudah dipasang di `rps-backend`: Session / Game Session [Read] dan Lobby / Notification [Create] (`docs/progress.md`, tabel permission).
- Template `rps-duel` tidak berubah. Inactive timeout 60 detik sudah menjadi masa tunggu yang wajar untuk lawan yang terputus.

### 3.5 Hadiah per ronde (keputusan user 2026-11-28)

- Setiap ronde rematch adalah match penuh: `rps-matches` +1 untuk keduanya, `rps-wins` +1 untuk pemenang, dan +10 RPSC (`RPS_WIN_REWARD`) untuk pemenang.
- Tidak ada batas ronde per session.
- Risikonya: dua akun yang bekerja sama bisa farming RPSC lebih cepat daripada lewat antrean. Risiko ini dicatat di `docs/progress.md` bagian "Cut-line & utang teknis" pada Fase 1. Telemetry membawa `round` dan event `rps_rematch`, jadi pola farming tetap terlihat di Game Telemetry.

## 4. Model ronde dan idempotensi

Intinya: kunci efek bernilai berubah dari `sessionId` menjadi `(sessionId, round)`, dan data lama tetap terbaca sebagai ronde 1.

| Bagian | Hari ini | Rancangan |
| --- | --- | --- |
| `MatchResult` (`packages/shared/src/types.ts`) | `sessionId` adalah kunci idempotensi | Tambah `round: number`. Kuncinya `matchKey = "<sessionId>#<round>"` |
| Guard stat (`services/progression.ts`) | `applied` Set per `sessionId`; dedupe `rps-history` per `sessionId` | Set per `matchKey`; dedupe `m.sessionId === result.sessionId && (m.round ?? 1) === result.round` |
| `HistoryEntry` (`rps-history`) | `{ sessionId, outcome, move, opponentId, resolvedAt }` | Tambah `round`. Entri lama tanpa `round` dibaca sebagai ronde 1 |
| Guard koin (`services/economy.ts`) | `rewarded` Set per `sessionId` | Set per `matchKey`; metadata kredit `{ sessionId, round }` |
| Lobby `rps_match_resolved` | `{ sessionId }` | `{ sessionId, round }` |
| Telemetry `rps_match_resolved` | `schema_version` 1 | `schema_version` 2, tambah `round` |
| Telemetry baru `rps_rematch` | tidak ada | `{ schema_version, sessionId, round, outcome, waitedMs }` dengan `outcome` = `started`, `declined`, `cancelled`, `expired`, atau `opponent_left` |

Celah non-atomik yang sudah tercatat (Phase 5 dan 6 di `docs/progress.md`) tidak berubah: kunci baru hanya menggeser satuan "sekali" dari session ke ronde.

## 5. Kontrak client-server

### 5.1 Endpoint

Semua endpoint ada di balik plugin `auth` (signature JWKS, `exp`, claim `namespace`). Pemain selalu diambil dari claim `sub`, dan body divalidasi JSON schema Fastify dengan `additionalProperties: false`. Semua aksi memakai POST supaya CORS dedicated server (`GET, POST`, `plugins/cors.ts:16`) tidak perlu berubah.

| Method dan path | Body | Balasan sukses | Penolakan |
| --- | --- | --- | --- |
| `POST /matches/:sessionId/moves` | `{ move, equippedSkin?, round }` | `MatchStatusResponse` | yang sudah ada, ditambah `409 stale_round` (ronde bukan ronde berjalan) |
| `GET /matches/:sessionId` | | `MatchStatusResponse` (kini dengan `round` dan `rematch`) | `403 not_a_member`, `403 wrong_server` |
| `POST /matches/:sessionId/rematch` | `{ round, intent: "request" \| "withdraw" }` | `MatchStatusResponse` | `409 round_not_finished`, `409 stale_round`, `409 opponent_disconnected`, `409 opponent_left`, `409 rematch_closed`, `403 not_a_member`, `403 not_a_duel` |

Schema body rematch: `round` integer 1 sampai 100000, `intent` enum. `round` di body adalah ronde yang **baru selesai** menurut client. Kalau wasit sudah di ronde lain, jawabannya `stale_round`, sehingga klik dari layar yang tertinggal tidak memulai ronde yang salah.

### 5.2 Bentuk response

```ts
// Reply of GET /matches/:sessionId, a submitted move, and a rematch intent.
export interface MatchStatusResponse {
  sessionId: string;
  // The round the referee is on now (1 for the first round of a session).
  round: number;
  status: 'waiting' | 'resolved';
  youMoved: boolean;
  opponentMoved: boolean;
  // SECURITY: null until both moves of this round are in.
  result: MatchResult | null;
  rematch: RematchView;
}

export interface RematchView {
  state: 'none' | 'offered_by_you' | 'offered_by_them' | 'closed';
  // The round an accepted offer would start (round + 1).
  forRound: number;
  // Relative, not an epoch time: the browser and the referee clocks can drift (match/adopt.ts keeps 30 s of slack for the
  // same reason). Null unless an offer is open.
  expiresInMs: number | null;
  // Why the last offer of this round ended, so both screens can say it once. Null before any offer.
  ended: { reason: 'expired' | 'cancelled' | 'declined' | 'opponent_left'; by: 'you' | 'them' | null } | null;
}
```

Aturan keamanan untuk schema response (`routes/matches.ts:14-36`): allowlist ditambah `round` dan `rematch` saja. Tidak ada field yang membawa move atau skin ronde berjalan sebelum hasilnya ada, dan tes route membuktikannya.

### 5.3 Notifikasi Lobby `rps_rematch_update`

- Topic baru `AGS_CONFIG.lobbyTopics.rematchUpdate = 'rps_rematch_update'`. Topic freeform tidak perlu konfigurasi Admin Portal.
- Payload hanya `{ sessionId, round }`. Notifikasi berarti "ada yang berubah". Client selalu membaca ulang `GET /matches/:sessionId`, sehingga urutan dan duplikat notifikasi tidak penting (pola yang sama dengan `rps_match_resolved`).

| Kejadian di wasit | Yang diberi tahu |
| --- | --- |
| Tawaran dibuka | lawan dari peminta |
| Ronde baru dimulai | kedua pemain |
| Tawaran dibatalkan atau ditolak | pemain yang satunya |
| Tawaran kedaluwarsa | kedua pemain |
| Lawan terlihat `gone` | pemain yang memanggil (lewat response), tanpa notifikasi ke yang sudah pergi |

### 5.4 Polling sebagai cadangan

Selama `resolved` dan tombol belum di state final, client membaca `GET /matches/:sessionId` setiap 3 detik (`POLL_MS` yang sudah ada). Polling berhenti saat ronde baru dimulai, saat pemain keluar, atau saat rematch tertutup permanen. Notifikasi yang hilang paling lama terlambat satu interval.

## 6. State machine server (per session)

Intinya: semua perubahan tawaran terjadi di satu bagian kode tanpa `await`, dan setiap request membaca AGS dulu.

```ts
interface SessionMatch {
  round: number;                      // starts at 1
  rounds: Map<number, RoundEntry>;    // moves, skins, firstMoveAt, result of each round
  offer: { by: string; forRound: number; openedAt: number; expiresAt: number } | null;
  closed: boolean;                    // declined or opponent gone: no more offers this round
  ended: { reason: 'expired' | 'cancelled' | 'declined' | 'opponent_left'; by: string | null } | null;
  lastSeenAt: number;                 // for the memory sweep
}
```

Urutan setiap request rematch:

1. `acceptSession(sessionId)` (khusus DS), lalu `ags.getGameSession(sessionId)` dengan token server.
2. Pemanggil harus `active` atau `disconnected`, kalau tidak `403 not_a_member`. Template harus duel, kalau tidak `403 not_a_duel`.
3. Mulai dari sini tanpa `await`: cek ronde, cek tawaran, tulis state, kumpulkan notifikasi.
4. Setelah state ditulis: kirim notifikasi dan telemetry (best effort, kegagalannya hanya di-log, sama seperti `afterMatch`).

| # | Kejadian | Syarat | Hasil | Notifikasi |
| --- | --- | --- | --- | --- |
| 1 | `request` dari X untuk ronde r | r = ronde berjalan, ronde sudah resolved, tidak ada tawaran, tidak `closed`, lawan `active` | tawaran `{ by: X, forRound: r+1, expiresAt: now + 15 s }` | lawan |
| 2 | `request` dari Y, dan tawaran dari X terbuka | Y bukan X | ronde menjadi r+1, tawaran dan `ended` dikosongkan, `RoundEntry` baru | keduanya |
| 3 | `request` ulang dari X | tawaran X masih terbuka | tidak berubah (idempotent) | tidak ada |
| 4 | `withdraw` dari X (peminta) | tawaran X terbuka | tawaran dihapus; `ended = { cancelled, by: X }`; boleh meminta lagi | lawan |
| 5 | `withdraw` dari Y (penerima) | tawaran X terbuka | `closed = true`; `ended = { declined, by: Y }` | X |
| 6 | `withdraw` dari Y tanpa tawaran | ronde resolved | `closed = true`; `ended = { declined, by: Y }` (Y memilih match lain lebih dulu) | X |
| 7 | timer kedaluwarsa | tawaran terbuka | tawaran dihapus; `ended = { expired, by: null }`; boleh meminta lagi | keduanya |
| 8 | lawan terbaca `gone` pada request apa pun | | `closed = true`; `ended = { opponent_left }`; `409 opponent_left` untuk `request` | pemanggil (response) |
| 9 | `request` saat lawan `disconnected` | | tidak berubah; `409 opponent_disconnected` | tidak ada |
| 10 | `request` saat `closed` | | `409 rematch_closed` | tidak ada |
| 11 | `request` atau move dengan ronde lain | | `409 stale_round` | tidak ada |
| 12 | `request` saat ronde belum resolved | | `409 round_not_finished` | tidak ada |

Waktu dan memori:

- `REMATCH_OFFER_SECONDS = 15` di `packages/shared/src/rules.ts`, satu sumber untuk server dan teks client.
- Timer kedaluwarsa memakai scheduler yang bisa diinjeksi (`setTimer` di `MatchServiceOptions`, pola `now` yang sudah ada), sehingga tes memakai jam palsu. Setiap akses juga mengecek kedaluwarsa secara lazy, sehingga timer yang terlambat tidak membuat tawaran hidup lebih lama.
- Sweep setiap 60 detik menghapus entri session yang tidak disentuh selama 15 menit. Ini sekaligus menutup utang "entri yang selesai belum dibersihkan" (Phase 4 di `docs/progress.md`).
- Backend yang di-restart kehilangan semua ronde. Client yang sedang di ronde 2 lalu membaca `round: 1, status: "waiting"` dan menampilkan "The match server restarted. Leave the match and find a new one." Ini batas DS-lite yang sudah tercatat; versi produksinya adalah dedicated server atau Extend dengan storage.

## 7. State tombol di client

### 7.1 Daftar state

Nama state mengikuti permintaan user. Nama di kode memakai camelCase.

| State | Kode | Arti | Diturunkan dari |
| --- | --- | --- | --- |
| IDLE | `idle` | Tombol "Play again" aktif | ronde resolved, kedua pemain `active`, tawaran `none`, Lobby tersambung |
| WAITING_OPPONENT | `waiting` | Kamu sudah meminta | `rematch.state = offered_by_you` |
| INCOMING_REQUEST | `incoming` | Lawan meminta lebih dulu | `rematch.state = offered_by_them` |
| STARTING | `starting` | Kedua pemain setuju, ronde baru sedang dibuka | response atau GET dengan `round` lebih besar, sebelum `ROUND_STARTED` diproses |
| OPPONENT_DISCONNECTED | `disconnected` | Lawan terputus, kursinya masih dipesan | presence lawan `disconnected` |
| OPPONENT_LEFT | `left` | Lawan meninggalkan session | presence lawan `gone`, atau `ended.reason = opponent_left` |
| SESSION_TERMINATED | `terminated` | Session diakhiri dedicated server | `statusV2 = TERMINATED`, atau notifikasi `OnSessionEnded` |
| DECLINED | `declined` | Salah satu pemain menolak | `ended.reason = declined` |
| EXPIRED | `expired` | Tawaran habis tanpa jawaban | `ended.reason = expired` dan tawaran `none` |
| OFFLINE | `offline` | Lobby kamu sendiri putus | koneksi Lobby bukan `connected` |

`EXPIRED` dan pembatalan oleh peminta kembali ke perilaku IDLE: tombol aktif lagi, dengan satu baris alasan.

### 7.2 Diagram

```text
                 ronde resolved, kedua pemain active
                               │
                               ▼
      ┌─────────────────────  IDLE  ─────────────────────┐
      │ kamu klik             │ lawan meminta            │ lawan terputus
      │ "Play again"          │ lebih dulu               │ (DISCONNECTED)
      ▼                       ▼                          ▼
WAITING_OPPONENT        INCOMING_REQUEST         OPPONENT_DISCONNECTED
  │  lawan "Decline" ──►     │  kamu "Decline" ──►      │  kembali (CONNECTED) ──► IDLE
  │      DECLINED            │      DECLINED            │  60 s habis (DROPPED) ──► OPPONENT_LEFT
  │  15 s habis ──► EXPIRED  │  15 s habis ──► EXPIRED  │
  │  kamu batal ──► IDLE     │  lawan batal ──► IDLE    │
  │                          │                          │
  │ lawan juga meminta       │ kamu "Accept rematch"    │
  └────────────┬─────────────┘
               ▼
           STARTING ──► ROUND_STARTED: in_session, ronde + 1

EXPIRED berperilaku seperti IDLE dengan satu baris alasan (tombol aktif lagi).
Dari state mana pun: lawan gone ──► OPPONENT_LEFT · dedicated server mengakhiri session ──► SESSION_TERMINATED
                     Lobby kamu putus ──► OFFLINE (kembali ke state hasil pembacaan ulang setelah resync)
```

### 7.3 Fungsi murni `rematchControl`

Berkas baru `apps/client/src/match/rematchControl.ts`, tanpa React dan tanpa SDK, sehingga semua baris tabel 7.1 diuji dengan Vitest.

```ts
export interface RematchInput {
  match: MatchState;                 // must be 'resolved' for any control
  view: RematchView | null;          // last server view, null before the first read
  opponent: Presence | 'terminated' | null;
  lobbyConnected: boolean;
  pending: 'request' | 'withdraw' | null; // a click still in flight
  referee: Referee['kind'];          // 'table' never gets a rematch
}

export function rematchControl(input: RematchInput): RematchControl;
```

Urutan prioritas, dari yang paling kuat:

1. Bukan `resolved`, atau wasitnya Liar's Table: tidak ada kontrol rematch.
2. Lobby kamu sendiri putus: `offline`.
3. Presence lawan dari AGS: `terminated`, `left`, lalu `disconnected`.
4. View wasit: `closed` dengan alasannya, `offered_by_you`, `offered_by_them`, atau `none` dengan `ended` terakhir.
5. Klik yang masih berjalan: tombolnya nonaktif dengan `aria-busy`, labelnya tidak berganti (supaya tidak berkedip).

### 7.4 Sumber real-time

| Kejadian | Jalur tercepat | Cadangan |
| --- | --- | --- |
| Lawan meminta, menerima, membatalkan, menolak | `rps_rematch_update` → GET | polling 3 s |
| Lawan klik "Leave the match" atau "Find a Quick Match" | `withdraw` → notifikasi, lalu `OnSessionMembersChanged` (LEFT) | polling 3 s |
| Lawan menutup tab | keepalive `withdraw`, lalu AGS DISCONNECTED → `OnSessionMembersChanged` | polling 3 s |
| Jaringan lawan hilang | AGS DISCONNECTED setelah Lobby mendeteksi putus | polling 3 s |
| Lawan tidak kembali 60 s | AGS DROPPED → `OnSessionMembersChanged` | polling 3 s |
| Lobby kamu putus | `connection` di `ags/lobby.ts` | resync setelah reconnect |

Perubahan pendukung di `match/matchStore.ts`:

- `refreshFromAgs()` juga membaca ulang duel saat `resolved`, bukan hanya `in_session` (baris 254).
- Polling juga berjalan saat `resolved`, selama kontrol rematch belum final (baris 108).
- Handler `rps_rematch_update` memanggil pembacaan ulang yang sama dengan `rps_match_resolved`.

Target waktunya diukur di E2E, bukan dijanjikan. Laporan Fase 3 menyebut angka nyata, misalnya "tombol nonaktif 1,4 s setelah B klik Leave".

### 7.5 Event `ROUND_STARTED` di `matchMachine`

- `MatchState` `in_session` dan `resolved` mendapat field `round`.
- Event baru `{ type: 'ROUND_STARTED'; sessionId; round }` hanya berlaku dari `resolved` dengan `sessionId` yang sama dan `round` yang lebih besar. Event yang terlambat atau ganda tidak mengubah apa pun, sejalan dengan komentar di `matchMachine.ts:23-24`.
- `MATCH_RESOLVED` hanya berlaku bila `result.round` sama dengan ronde di state. Poll ronde 1 yang terlambat tidak bisa menimpa ronde 2.

### 7.6 Checklist reset ronde

Intinya: ronde baru harus bersih, tanpa sisa hasil, skin, suara, atau animasi dari ronde sebelumnya.

| State | Pemilik | Cara reset |
| --- | --- | --- |
| `myMove`, `opponentMoved` | `match/matchStore.ts` | dikosongkan saat `ROUND_STARTED` (perluasan logika "session baru" di baris 102-103) |
| `error`, `errorCode`, `errorFromPoll`, `busy` | `match/matchStore.ts` | dikosongkan |
| tawaran dan view rematch | `match/matchStore.ts` | dikosongkan |
| `reward` dan `lastResolved` | `state/player.ts`, `state/playerStore.ts` | dikunci `"<sessionId>#<round>"`, sehingga koin ronde 2 dibaca ulang |
| Kartu hasil dan `[data-role="opponent-move"]` | `panels/MatchPanel.tsx` | `VerdictCard` memakai `key` per ronde dan di-unmount saat `in_session`; atribut ronde 1 hilang sebelum move ronde 2 dikirim (uji kebocoran dan `e2e-skins`) |
| Panggung clash | `match/clashSequencer.ts` (dokumen 03) | `reset` per `matchKey` |
| Ekor stinger, ducking | `audio/director.ts` (dokumen 04) | stinger dihentikan, ducking dilepas |
| BGM | `audio/bgm.ts` | **tidak** di-restart; hanya gain layer yang berganti |
| Presence Lobby | `ags/lobby.ts` | tetap `match` |

### 7.7 Keluar, menutup tab, dan sign out

- "Find a Quick Match" dari `resolved`: kirim `withdraw` (kalau rematch belum final), lalu `leaveGameSession`, lalu antre. Urutannya memperluas `quickMatch()` di `matchStore.ts:301`.
- "Leave the match": `withdraw`, lalu `leaveGameSession`.
- `beforeunload`: kalau ada tawaran terbuka, kirim `POST /api/matches/:id/rematch {"intent":"withdraw"}` dengan `keepalive: true` dan header token, mengikuti pola `cancelTicketOnUnload` (`ags/matchmaking.ts:27-34`). Ini best effort; status DISCONNECTED dari AGS tetap menjadi jaring pengaman.
- Sign out dari `resolved`: sama seperti "Leave the match".

## 8. UX layar hasil

### 8.1 Tata letak

```text
┌─ Arena ─────────────────────────────────────┐
│ Match over                        (headline) │
│ ┌──────── panggung clash (dokumen 03) ─────┐ │
│ │  You  ▸▸▸ [rock]        [scissors]  RPS T│ │
│ └──────────────────────────────────────────┘ │
│            [ You win ]          (stempel)    │
│  You: rock        VS     RPS Tester 2:       │
│                          scissors            │
│                          [Wants a rematch]   │  ← pip lawan
│  +10 RPSC received. Wins 12.                 │
│ RPS Tester 2 wants a rematch.  0:11          │  ← status line, hitung mundur terpisah
│ [Accept rematch] [Decline] [Leave the match] │  ← slot 1, 2, 3
└──────────────────────────────────────────────┘
```

Di 320 px ketiga tombol membungkus ke baris baru dengan jarak 8 px. Slot 1 selalu tombol pertama, sehingga fokus keyboard tidak hilang saat state berganti (UX-30, `MatchPanel.tsx:209`).

### 8.2 Per state

| State | Status line | Slot 1 | Slot 2 | Slot 3 | Fokus | Suara (dokumen 04) |
| --- | --- | --- | --- | --- | --- | --- |
| IDLE | "Play again, or leave the match to free your seat." (seri: "Draw. Play again to settle it.") | "Play again" (primary) | "Find a Quick Match" | "Leave the match" | tidak dipindah | |
| WAITING_OPPONENT | "Waiting for RPS Tester 2 to accept." + `0:12` | "Cancel rematch" | "Find a Quick Match" | "Leave the match" | tetap di slot 1 | `ui-click` |
| INCOMING_REQUEST | "RPS Tester 1 wants a rematch." + `0:12` | "Accept rematch" (primary) | "Decline" | "Leave the match" | tidak dipindah | `rematch-rin` |
| STARTING | "Rematch on. Round 2." | "Play again" nonaktif | | | dipindah ke grid move setelah ronde terbuka, hanya bila fokus ada di slot 1 | `hyoshigi-double` |
| OPPONENT_DISCONNECTED | "RPS Tester 2 lost connection. The rematch waits for them." | "Play again" nonaktif | "Find a Quick Match" (primary) | "Leave the match" | ke slot 2 bila fokus ada di slot 1 | |
| OPPONENT_LEFT | "RPS Tester 2 left the session." | "Play again" nonaktif | "Find a Quick Match" (primary) | "Leave the match" | ke slot 2 bila fokus ada di slot 1 | `rematch-closed` |
| SESSION_TERMINATED | "This session has ended." | "Play again" nonaktif | "Find a Quick Match" (primary) | "Leave the match" | ke slot 2 bila fokus ada di slot 1 | `rematch-closed` |
| DECLINED | "RPS Tester 2 declined the rematch." / "You declined the rematch." | "Play again" nonaktif | "Find a Quick Match" (primary) | "Leave the match" | ke slot 2 bila fokus ada di slot 1 | `rematch-closed` |
| EXPIRED | "No answer from RPS Tester 2." / "The rematch offer from RPS Tester 1 expired." | "Play again" (primary) | "Find a Quick Match" | "Leave the match" | tidak dipindah | `rematch-closed` |
| OFFLINE | Notice yang sudah ada: "Reconnecting to the game. Match updates resume once you are back online." | "Play again" nonaktif | "Find a Quick Match" nonaktif | "Leave the match" | tidak dipindah | |

Aturan yang berlaku di semua state:

- Tabel di atas berlaku setelah clash selesai. Selama clash (paling lama 2,42 detik, dokumen 03 bagian 5) slot 1 berisi tombol "Skip". Tawaran yang masuk selama clash baru tampil setelah clash selesai atau di-skip, dan hitung mundurnya tetap berjalan dari waktu terima.
- Satu tombol primary per layar (`ui-design.md` §7). Saat menunggu jawaban lawan tidak ada primary, karena tidak ada aksi utama untukmu.
- Tombol "Play again" yang mati tetap di tempatnya dengan atribut `disabled` dan `aria-describedby` yang menunjuk status line. Tombol tidak pernah hilang tanpa alasan tertulis (R-26).
- Tombol "Play Liar's Table" hanya tampil di `idle`, tidak di `resolved`, supaya layar hasil punya paling banyak tiga aksi.
- Liar's Table (`referee.kind === 'table'`) tidak mendapat Play again. Tombol "Back to the Arena" di meja tetap seperti sekarang.
- Dari ronde 2, headline saat memilih menjadi "Round 2. Choose your move." Uji kebocoran tidak terpengaruh, karena teks itu tidak pernah menyebut move.

### 8.3 Copy final dan asalnya

UI berbahasa Inggris (`ui-design.md` §8), jadi contoh berbahasa Indonesia dari permintaan dipetakan begini:

| Permintaan | String UI |
| --- | --- |
| "Menunggu konfirmasi lawan..." | "Waiting for RPS Tester 2 to accept." |
| "Lawan menantang tanding ulang!" | "RPS Tester 1 wants a rematch." |
| "Lawan telah meninggalkan sesi" | "RPS Tester 2 left the session." |
| Terima / Tolak | "Accept rematch" / "Decline" |
| Find New Match / Back to Lobby | "Find a Quick Match" / "Leave the match" (label yang sudah ada dan sudah menjadi kontrak E2E) |

Ejaan Amerika mengikuti kode yang ada ("Matchmaking canceled."), jadi pembatalan ditulis "RPS Tester 1 canceled the rematch."

### 8.4 Aksesibilitas

- **Live region:** satu teks `role="status"` khusus rematch (`[data-role="rematch-status"]`, sr-only) mengumumkan setiap perubahan state sekali. Hitung mundur yang berdetak tidak pernah ada di dalam live region, sama seperti tray undangan.
- **Fokus:** fokus hanya dipindah kalau elemen yang sedang fokus menjadi nonaktif. Tujuannya slot 2, atau grid move saat ronde baru terbuka.
- **Keyboard:** semua kontrol adalah `<button>` native (Enter dan Space), dengan cincin fokus `--ink` yang sudah ada.
- **Forced colors:** pip "Wants a rematch" memakai `border: 3px solid CanvasText`, sesuai pola stempel di `ui-design.md` §4a.
- **Reduced motion:** banner tawaran muncul tanpa gerak; pip dan teks tetap ada.

### 8.5 Menarik perhatian tanpa slop

Tawaran lawan harus terlihat dalam sekejap tanpa modal yang menutupi hasil:

- pip "Wants a rematch" di caption lawan, dengan bahasa visual `PlayerPod` yang sudah dikenal;
- satu `stamp-in` (`--dur-beat`) pada status line tawaran, tanpa pulsa berulang (R-39 dan §4a melarang loop);
- chime rin (dokumen 04);
- di layar lain: baris tray dan badge status bar (8.6).

Yang tidak dipakai: modal, confetti, glow, dan animasi yang berdenyut terus.

### 8.6 Di luar layar Arena

- **Tray global** (`shell/InviteTray.tsx`): baris "Rematch from RPS Tester 1" dengan "Accept" dan "Decline", hitung mundur "11 s left", dan atribut `[data-rematch-session]`. Atribut `[data-session-id]` tidak dipakai karena `e2e-duel` memilih undangan dengan selector itu (G-8). "Accept" membawa pemain ke `#arena`, seperti undangan duel.
- **Badge status bar:** `matchLabel` (`shell/StatusBar.tsx:16-29`) menampilkan "Rematch offer" alih-alih "Result" selama ada tawaran masuk.

### 8.7 Hitung mundur 15 detik

- Lima belas detik cukup untuk mendengar chime, membaca nama, dan berpindah layar dari tray. Waktu itu juga cukup singkat sehingga peminta tidak terlalu lama terjebak menunggu.
- Wasit pemilik waktunya. Client menghitung `deadline = waktu terima + expiresInMs` dan menampilkan `formatDuration` (`lib/time.ts`).
- Di detik 0 client tidak menebak. Status line menjadi "Checking…" sampai notifikasi atau poll membawa `ended.reason = expired`.

## 9. Edge case

| Kasus | Yang terjadi |
| --- | --- |
| A dan B menekan Play again bersamaan | Request pertama membuka tawaran, request kedua memulai ronde 2 (baris 1 dan 2 tabel 6). Layar A mungkin sempat menampilkan WAITING sepersekian detik sebelum notifikasi `round: 2` datang. Tidak ada error |
| Notifikasi hilang | Polling 3 s menutupnya |
| Notifikasi ganda atau terbalik | Client selalu membaca GET; `ROUND_STARTED` dan `MATCH_RESOLVED` mengabaikan ronde yang tidak cocok |
| A meminta lalu menutup tab | keepalive `withdraw` → B melihat "RPS Tester 1 canceled the rematch."; kalau request itu gagal terkirim, B melihat OPPONENT_DISCONNECTED dari AGS, lalu OPPONENT_LEFT setelah 60 s |
| Lobby B putus di tengah tawaran | Tawaran tetap berjalan sampai kedaluwarsa. A melihat OPPONENT_DISCONNECTED. Kalau B kembali sebelum 60 s, A kembali ke WAITING atau IDLE sesuai view wasit |
| Tab B di background | Timer dibatasi browser, tetapi notifikasi WebSocket tetap masuk dan chime tetap berbunyi (dokumen 04). Polling yang melambat hanya menunda cadangan |
| Backend di-restart | Bagian 6, poin terakhir |
| Reload saat `resolved` | Reload berarti sign out (`ui-design.md` §6). `beforeunload` mengirim `withdraw` |
| Sign in ulang dengan duel yang ronde terakhirnya resolved | `adoptActiveDuel` meninggalkannya seperti hari ini; rematch tidak dilanjutkan lintas sign in |
| Private Duel | Sama persis. Party tetap ada di samping duel |
| Liar's Table | Tidak ada Play again (bagian 8.2) |
| Duel AMS | Sejak Fase 4 (2026-11-28) Play again juga ada untuk `rps-duel-ams` yang server-nya AVAILABLE; selama server menunggu (`waiting`) atau gagal (`failed`) tidak ada kontrol rematch |
| Satu pemain tidak pernah memilih di ronde 2 | Sama seperti ronde 1 hari ini: lawannya bisa "Leave the match" |

## 10. Dedicated server AMS (Fase 4, opsional dan berbiaya)

- `ds/lifecycle.ts` mendapat fase `rematch_window` setelah `resolved`: selama tawaran mungkin (lawan `active`), server tidak keluar. Event `round_started` mengembalikan fase ke `in_session` dengan `claimedAt` baru untuk `matchTimeoutMs`.
- Server keluar dengan kode 0 kalau rematch final (ditolak atau lawan pergi) dan masa tenggang hasil habis, kalau tidak ada tawaran dalam 60 s setelah resolve, atau kalau AMS meminta drain.
- Ronde tetap dibatasi session timeout fleet (1800 s menurut `ams-fleet`, `docs/progress.md` Phase 9). Keputusan "tanpa batas ronde" tetap berlaku sampai batas infrastruktur itu.
- Fase 2 sempat memakai `allowRematch: false` di dedicated server. Fase 4 menggantinya dengan `allowRematch: () => !state.draining && !state.exit`, dan setiap efek rematch memberi tahu lifecycle (`round_started` atau `rematch_activity`).
- CORS tidak berubah karena semua aksi memakai POST. Keepalive lintas origin dengan preflight masih `VERIFY` (dokumen 01 bagian 7.2).
- Verifikasi lewat `pnpm ams:local`. `e2e-ams --cloud` hanya dijalankan kalau user mengizinkan, karena fleet berbiaya.

## 11. Rencana uji untuk fitur ini

| Lapisan | Yang diuji | Berkas |
| --- | --- | --- |
| Shared | `presenceOf` untuk setiap status, termasuk `statusV2` kosong | `packages/shared/src/session-status.test.ts` |
| Server, unit | Setiap baris tabel 6 dengan jam dan scheduler palsu; tekan bersamaan; idempotensi ronde 2 di progression dan economy; entri riwayat lama tanpa `round` | `services/match.test.ts`, `progression.test.ts`, `economy.test.ts` |
| Server, route | Schema body (`round`, `intent`), kode penolakan, response tanpa move ronde berjalan | `routes/matches.test.ts` |
| Client, unit | `ROUND_STARTED` dan `MATCH_RESOLVED` per ronde; setiap baris tabel 7.1 lewat `rematchControl` | `match/matchMachine.test.ts`, `match/rematchControl.test.ts` |
| Uji curang | Orang luar meminta rematch (403), ronde palsu (409 `stale_round`), satu pemain tidak bisa memulai ronde sendirian, move untuk ronde mendatang (409) | `scripts/cheat-tests.mjs` |
| E2E | Skenario terima, tolak, tekan bersamaan, keluar, tutup tab (`--slow` menunggu DROPPED 65 s), kedaluwarsa, uji kebocoran ronde 2, wallet +10 per kemenangan, console bersih, run `--reduced-motion` | `scripts/e2e-rematch.mjs` (baru, masuk `e2e-all` setelah `e2e-duel`) |

Kontrak E2E baru (masuk `ui-design.md` §10 pada Fase 3): `[data-match-phase][data-match-round]`, `[data-rematch="idle|waiting|incoming|starting|disconnected|left|terminated|declined|expired|offline"]`, `[data-role="rematch-status"]`, baris tray `[data-rematch-session]`, score-row Debug Drawer "Round", "Rematch", dan "Opponent presence", serta teks tombol "Play again", "Cancel rematch", "Accept rematch", dan "Decline".
