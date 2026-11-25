# M3 · The Online package: progression and commerce

Checklist untuk menyelesaikan M3 New Engineer Program. Tracker: Notion → database **Checklist**, item M3 di kolom `Dzakwan`.

**Goal M3:** answer a studio's "how do I…" question about the core game features.

## Status

| Item | Tipe | Isi | Status |
| --- | --- | --- | --- |
| Persiapan | Setup | sync `justice-platform-service`, `justice-cloudsave-service`, `justice-social-service` | selesai 2026-11-24 |
| M3.1 | Learn | Statistics → Leaderboard → Achievement dan Challenge | |
| M3.2 | Learn | Cloud Save + CLAUDE.md `justice-cloudsave-service` (Go) | |
| M3.3 | Learn | Store → order → entitlement → wallet, Inventory + CLAUDE.md `justice-platform-service` (Java) | |
| M3 Do | Do | stat → leaderboard, item store dibeli virtual currency → entitlement, clone service Go + unit test | selesai 2026-11-24, lihat [M3 Do](#m3-do-bukti) |
| M3 Prove | Prove | service map paket Online: owns, who calls, events | draft Confluence [03. A Service Map of the Online Package](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/5263097888) (2026-11-24); dua figure di `docs/m3-prove/` (`online-owners`, `online-events`, PNG + SVG) belum dilampirkan |

## Materi

| Artifact | Isi |
| --- | --- |
| [Peta Online AGS](https://claude.ai/artifact/3GgToWh6uDeJehbGo9VSYT) | Hub: peta 7 service, CLAUDE.md Go vs Java, modulith, template menjawab pertanyaan studio, checklist 7 langkah |
| [Satu Stat, Banyak Reaksi](https://claude.ai/artifact/3kVGdmnLKdHJMzUQ4SkKHD) | M3.1: diagram fan-out event `statistic`, empat service, enam pertanyaan studio |
| [Peta Record Cloud Save](https://claude.ai/artifact/KJPg4wEiNuqfnnqpd2ax7w) | M3.2: matriks record, tiga record RPS Arena, endpoint concurrent (`updatedAt`, 412) |
| [Dari Katalog ke Dompet](https://claude.ai/artifact/6LPFUiLYKAK7mjXzSekaPp) | M3.3: katalog, tiga jalur barang sampai ke pemain, entitlement, wallet, Inventory |

Link file di dalam artifact terkunci ke commit:

| Repo | Commit |
| --- | --- |
| monorepo | `9495e22` |
| `ags-online-go` | `a7565e4` |
| `justice-social-service` | `d482f48` |
| `justice-leaderboard-service` | `659d4d0` |
| `justice-achievement-service` | `fa1682b` |
| `justice-challenge-service` | `7ff98d9` |
| `justice-cloudsave-service` | `17bcdd6` |
| `justice-platform-service` | `eceb814` |
| `justice-inventory-service` | `9dd0ef4` |
| `justice-api-specification` | `b30dff2` |

---

## Persiapan

- [x] Sync repo M3 di `~/projects/ags-pseudo-monorepo` (Node dari nvm):
  ```bash
  node sync-repos.ts --only justice-platform-service,justice-cloudsave-service,justice-social-service
  ```
  `justice-social-go-service` dan `justice-basic-go-service` tidak terdaftar di `ags-repos.yaml`, jadi tidak ikut ter-clone. Temuannya sama dengan M2.3.
- [x] Login CLI untuk perintah M3 (dicek 2026-11-24). Pakai profile **default** (domain game):
  ```bash
  ags auth login
  ```
  Social, Leaderboard, dan Achievement menolak profile `studio` (domain Admin Portal) dengan `20030 subdomain mismatch` untuk namespace `dzakwan-rpsarena`, meski login-nya berhasil. Profile `studio` tetap dipakai untuk admin read IAM seperti `ags iam users get` (M2).

## Peta service dan modulith

| Fitur | Repo | Bahasa | Modulith |
| --- | --- | --- | --- |
| Statistics | `core/justice-social-service` (modul `statistic`) | Java 21 | tidak ada |
| Statistics, versi Go | `justice-social-go-service` (module `social`, sejak `4732979`, 2026-11-19) | Go | `ags-online-go` |
| Leaderboard | `core/justice-leaderboard-service` | Go | `ags-online-go` |
| Achievement | `core/justice-achievement-service` | Go | `ags-online-go` |
| Challenge | `core/justice-challenge-service` | Go | `ags-online-go` |
| Cloud Save | `core/justice-cloudsave-service` | Go | `ags-online-go` (pin `17bcdd6a` = HEAD) |
| Store, order, entitlement, wallet, reward | `core/justice-platform-service` | Java 21 | tidak ada |
| Inventory | `core/justice-inventory-service` | Go | `ags-online-go` |

Belum dicek: versi Statistics mana, Java atau Go, yang melayani environment `dzakwan-rpsarena`.

### Catatan: `core.md` tertinggal lagi

`docs/groups/core.md:94` masih menulis enam service untuk `ags-online-go`. `.gitmodules` di `a7565e4` berisi delapan: `seasonpass` → `justice-seasonpass-go-service` (`eb34a9a`) dan `social` → `justice-social-go-service` (`4732979`) belum tercatat. Ini tambahan untuk kandidat PR dokumen dari M2.3.

## M3 Do: bukti

Dicek 2026-11-24. Konfigurasi AGS dibuat lewat `scripts/ags-setup.mjs` (`201993f`, `274fa78`) di namespace `dzakwan-rpsarena`.

| Bagian | Bukti |
| --- | --- |
| Stat → leaderboard | `rps-wins` dan `rps-matches`: `setBy SERVER`, `incrementOnly`, status `TIED` (sudah dipakai leaderboard). `rps-wins-alltime` memberi 1 poin per kemenangan (Phase 5). Leaderboard service membalas 503 sepanjang pengecekan 2026-11-24, jadi config-nya belum dibaca ulang hari itu |
| Item store + virtual currency → entitlement | Currency `RPSC` (`VIRTUAL`, 0 desimal); store `RPS Arena` published; `skin-rock-gold` = `INGAMEITEM`, `DURABLE`, `ACTIVE`, 50 RPSC (region US). User 1 punya 5 entitlement skin `ACTIVE` dengan `source: PURCHASE` |
| Clone service Go | `core/justice-cloudsave-service` @ `17bcdd6` |
| Unit test | `make test-unit` hijau (exit 0, ±19 detik): 8 paket, 3 punya tes (`domain/models`, `grpc/configpromotion/utils`, `utils`), 26 tes top-level lulus (49 termasuk subtest), 0 gagal |

Cara menjalankan ulang (Go 1.26.11 di `~/.local/go`, tanpa sudo; git config global tidak diubah):

```bash
cd ~/projects/ags-pseudo-monorepo/core/justice-cloudsave-service
export PATH=$HOME/.local/go/bin:$PATH
export GOPRIVATE=bitbucket.org/accelbyte   # modul privat: jangan lewat proxy/sumdb publik
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0='url.git@ssh.bitbucket.org:.insteadOf' GIT_CONFIG_VALUE_0='https://bitbucket.org/'
go mod download   # pertama kali ±3 menit; memakai SSH key yang sama dengan clone
make test-unit    # CGO_ENABLED=0 go test -short -count=1 -timeout 5m <8 paket>
```

`make test-unit` sengaja tidak menyertakan `pkg/restapi` (librdkafka butuh CGO), `pkg/storage/mongodb` (butuh MongoDB asli), dan `pkg/worker` (`init()` langsung connect ke MongoDB dan Redis). Ketiganya hanya jalan di `make test`, yang butuh Docker Compose. Mesin ini belum punya Docker.

## Rantai event yang perlu diingat

```text
server → Statistics ──statistic/statItemUpdated──► Leaderboard (Redis sorted set)
                                                  ► Achievement ──achievement/userAchievementUnlocked──► Challenge, Rewards
                                                  ► Rewards (Platform)
Challenge: stat dibaca lewat REST saat Evaluate, bukan dari topic statistic

client createOrder → cek harga (32121) → debit wallet → fulfill → entitlementGranted ──► Inventory (opsional)
```

## Temuan untuk RPS Arena

- **Fulfillment V3** (`PUT /platform/v3/admin/namespaces/{ns}/users/{userId}/fulfillments/{transactionId}`) idempotent per `transactionId`. Dengan item `COINS` dan `transactionId` turunan dari `sessionId`, endpoint ini bisa menutup celah "kemenangan tidak dibayar" yang tercatat di `docs/progress.md`. Belum dicoba. Butuh permission `ADMIN:NAMESPACE:{ns}:USER:{userId}:FULFILLMENT [UPDATE]`.
- **Cloud Save punya endpoint concurrent** dengan `updatedAt` dan respons 412: untuk player record di `pkg/restapi/route.go:1422` dan untuk admin game record di `saveConcurrentAdminGameRecord`. ADR 004 menolak admin record per session karena concurrency belum terverifikasi. Varian admin player record belum dicek. Ini pertanyaan untuk ADR 004, belum keputusan.

## Langkah

Detail dan perintah ada di setiap artifact. Ringkasnya:

- [ ] M3.1: checklist 6 langkah di [Satu Stat, Banyak Reaksi](https://claude.ai/artifact/3kVGdmnLKdHJMzUQ4SkKHD).
- [ ] M3.2: checklist 5 langkah di [Peta Record Cloud Save](https://claude.ai/artifact/KJPg4wEiNuqfnnqpd2ax7w), termasuk membaca CLAUDE.md `justice-cloudsave-service`.
- [ ] M3.3: checklist 6 langkah di [Dari Katalog ke Dompet](https://claude.ai/artifact/6LPFUiLYKAK7mjXzSekaPp), termasuk membaca CLAUDE.md `justice-platform-service`.
- [ ] Buktikan isi modulith sendiri:
  ```bash
  cd ~/projects/ags-pseudo-monorepo
  ls core/ags-online-go/modules
  git -C core/ags-online-go config -f .gitmodules --get-regexp 'submodule\..*\.url'
  ```
- [ ] Tulis tabel perbandingan CLAUDE.md Go vs Java dengan kata-katamu sendiri.
- [ ] Jawab contoh lintas topik "100 koin saat menang 10 kali" memakai lima pertanyaan: fitur, konfigurasi, pemanggil, permission, jebakan.
- [ ] Centang M3 di Notion.
