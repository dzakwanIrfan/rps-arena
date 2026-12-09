# Log 1:1 Tony

## Action item aktif
| # | Item | Dari | Status | Bukti |
| --- | --- | --- | --- | --- |
| 1 | AFT-969: buktikan dari log apakah kegagalan validasi MD berasal dari instruksi/validasi skill | 1:1 8 Des | belum | |
| 2 | AFT-969: hook harus return error setelah retry habis, bukan publish template yang salah | 1:1 8 Des | belum | |
| 3 | AFT-969: eksperimen output JSON terstruktur, post-process jadi MD | 1:1 8 Des | belum | |
| 4 | AFT-969: ukur biaya dan dampak JSON vs MD pakai regression test yang ada, baru putuskan | 1:1 8 Des | belum | |

---

## 2026-12-08 (1:1 pertama)
Gemini notes: https://docs.google.com/document/d/18hx8lthiU_O99OJ-K42Tn4kyMSWuXy_J8BZWMGSvFNc/edit

- Tujuan 1:1 weekly: growth, feedback, brainstorming teknis langsung. Lebih cepat daripada review dokumen bolak-balik.
- Strategi AI perusahaan: bikin solusi pelanggan lebih murah dan gampang, sekalian dengan monitoring, troubleshooting, dan pricing. Kode doang nilainya kecil, yang dicari reliability dan stability.
- Role consolidation: batas dev/QA/SRE/PM makin hilang. Dev ngerjain sendiri test, deploy config, dan jawab pertanyaan requirement. Daily meeting nggak dianggap perlu.
- Mantan staf QA udah masuk timnya Tony buat bangun automation pakai QMetry. Ada juga yang pegang skill design web UI buat Admin Portal.
- Onboarding: ikuti plan Mas Dewa. Pertanyaan teknis ke Tony, biar Dewa nggak kewalahan.
- AFT-969: Tony nyaranin hook dicek supaya error setelah retry habis. Dia juga ngusulin output JSON terstruktur yang di-post-process jadi MD. Soal kekhawatiran biaya, jangan disimpulin sebelum ada eksperimen, ukur pakai regression test.
- Ekspektasi: kerja keras, kabarin status, tahan banting di troubleshooting open-ended, stuck maks 1 hari.

Catatan transkrip: "kummetry" = QMetry. Nama "Linga, Gupy, Afarin Afan" nggak jelas di transkrip, jadi nggak ditebak.
