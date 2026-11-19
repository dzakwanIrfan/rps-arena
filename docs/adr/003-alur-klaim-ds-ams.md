# ADR 003: Wasit DS-lite tetap HTTP; peta ke alur klaim dedicated server AMS

- Tanggal: 2026-11-18 · Phase: 7 · Status: keputusan "AMS tidak dipasang" digantikan oleh ADR 007 (2026-11-19); pemetaan dan alur klaim di bawah tetap berlaku

## Konteks

Di produksi, wasit match biasanya dedicated server (DS) yang diklaim oleh game session. Di proyek ini wasitnya backend Fastify yang dipanggil lewat HTTP (`POST /matches/:sessionId/moves`). ADR ini mencatat alur klaim AMS yang sebenarnya, bagian kode mana yang akan berpindah, dan kenapa malam ini AMS tidak dipasang.

## Alur klaim (dari dokumentasi AMS)

```text
1. client      -> Matchmaking v2: ticket di pool rps-quick
2. Matchmaking -> Session: membuat game session dari template rps-duel
3. Session     -> AMS: minta DS dengan claim key dari template (preferred -> client_version -> fallback)
4. AMS         -> fleet pertama yang claim key-nya cocok dan punya DS berstatus Ready di region yang sesuai
5. DS          : Ready -> In Session; Session menyimpan IP/port DS
6. Session     -> client (notifikasi Lobby): session berisi info DS -> client connect ke DS
7. DS selesai  -> akhiri session, keluar; atau menerima drain dari watchdog lalu keluar setelah match
```

Syarat di sisi DS, lewat watchdog lokal (`ws://localhost:5555/watchdog`, header `ams-dsid`):

- kirim `ready` sekali setelah selesai loading (Creating -> Ready);
- kirim `heartbeat` setiap 15 detik; DS yang terlambat jadi Unresponsive dan diganti;
- tangani `drain`: kalau idle langsung keluar, kalau sedang In Session selesaikan match lalu keluar.

Sisi konfigurasi: template `rps-duel` diberi DS Type `DS - AMS` dan claim key (misalnya `rps-v1`), fleet diberi claim key yang sama persis (case-sensitive), QoS aktif di region yang diminta, dan Buffer atau Min lebih dari 0. Kalau keduanya 0, klaim selalu gagal. Untuk uji lokal, `amssim run` meniru watchdog. Batasnya 10 registrasi DS lokal per namespace. Klaim lokal baru dianggap terbukti kalau log `amssim` menunjukkan DS connected, ready, dan heartbeat, ditambah satu klaim yang berhasil.

## Keputusan

Wasit tetap backend HTTP DS-lite. AMS tidak dipasang untuk proyek belajar ini.

Pemetaan kalau nanti pindah ke DS:

| Sekarang (DS-lite) | Di dedicated server AMS |
| --- | --- |
| `assertMember` membaca session dengan token `rps-backend` | DS tahu session miliknya dari klaim; tetap membaca member dari Session dengan identitas DS (`VERIFY`: cara DS menerima sessionId saat diklaim) |
| Move lewat `POST /matches/:id/moves` + JWT pemain | Move lewat koneksi game (WebSocket/UDP) ke IP/port DS; DS tetap memverifikasi pemain |
| `Map` di memori per proses | Memori DS itu sendiri: satu DS, satu match, tidak dibagi dengan proses lain |
| `afterMatch`: stat, wallet, notifikasi | Sama, dengan IAM client DS sendiri dan permission minimum yang sama |
| Restart backend menghapus match berjalan | DS mati di tengah match berarti match hilang; drain mencegah ini saat rollout |

Alternatif yang ditolak:

- **Memasang AMS malam ini.** Butuh build server Linux, fleet, upload image, dan provisioning VM (sampai 10 menit untuk start dingin). Biayanya tidak sebanding untuk game giliran dua langkah.
- **Client menentukan pemenang (P2P).** Melanggar aturan emas: client meminta, server dan AGS memutuskan.

## Konsekuensi

- Lebih mudah: satu proses Node untuk semua match, tes cukup `app.inject()`, dan tidak ada biaya fleet.
- Lebih sulit: state tersimpan di memori proses bersama. Restart menghapus match yang sedang berjalan, dan backend tidak bisa diskalakan horizontal tanpa store bersama (lihat ADR 004).
- Produksi: DS di AMS cocok untuk game real-time yang butuh tick server. Untuk suit yang hanya butuh dua request per match, satu DS per match terlalu mahal; jalur yang lebih masuk akal adalah Extend Service Extension (ADR 004). AMS tetap jadi pilihan kalau RPS Arena berkembang menjadi mode real-time.
- `VERIFY` sebelum implementasi: cara DS menerima sessionId saat diklaim, dan nama field status DS di game session yang dibaca client.
