# LevelFind: Website Rekomendasi Game PC

[![Kunjungi Website](https://img.shields.io/badge/Live%20Website-levelfind.my.id-d4a84b?style=for-the-badge)](https://www.levelfind.my.id/)
[![Katalog Game](https://img.shields.io/badge/Katalog-28.919%20Game%20Steam-1f2937?style=for-the-badge)](https://www.levelfind.my.id/)
[![License](https://img.shields.io/badge/License-MIT-2ea44f?style=for-the-badge)](LICENSE)

**LevelFind** adalah aplikasi web untuk membantu pemain menemukan game PC baru yang mirip dengan game favorit mereka, baik dari segi genre, tema, mekanik permainan, maupun cerita.

Berbeda dari daftar rekomendasi biasa yang sering terasa seperti "kotak hitam", LevelFind mengindeks **28.919 game Steam tervalidasi** dan dilengkapi penjelasan otomatis (**Explainable AI / XAI**) sehingga pengguna selalu tahu *alasan* di balik setiap game yang disarankan.

**Coba langsung di:** [https://www.levelfind.my.id/](https://www.levelfind.my.id/)

---

## Daftar Isi

- [Fitur Utama Website](#fitur-utama-website)
- [Cara Menggunakan LevelFind](#cara-menggunakan-levelfind)
- [Cara Kerja Sistem Rekomendasi](#cara-kerja-sistem-rekomendasi)
- [Memahami Indikator pada Kartu Game](#memahami-indikator-pada-kartu-game)
- [Ringkasan Teknologi](#ringkasan-teknologi)
- [Lisensi](#lisensi)

---

## Fitur Utama Website

### 1. Pencarian Cepat & Ramah Salah Ketik
- **Saran Judul Instan (*Autocomplete*):** Mulai ketik sebagian nama game, dan sistem langsung menampilkan judul yang paling relevan.
- **Koreksi Typo Otomatis:** Salah ketik ringan akan otomatis diarahkan ke judul game yang dimaksud, lengkap dengan pemberitahuan dan opsi saran judul terdekat jika game tidak ditemukan.
- **Riwayat Pencarian Bersih:** Judul game yang berhasil Anda cari tersimpan di browser agar mudah dibuka kembali tanpa menumpuk riwayat salah ketik.

### 2. Eksplorasi Instan lewat *Live Catalog Spotlight*
- Belum tahu ingin mencari game apa? Halaman beranda menampilkan **3 kartu pratinjau** yang diacak setiap kali halaman dimuat ulang dari koleksi **50 game populer terverifikasi**, siap diklik dalam satu langkah.

### 3. Filter & Pengurutan Interaktif
- **Atur Jumlah Hasil:** Pilih sendiri jumlah rekomendasi yang ingin dilihat (`6`, `12`, `18`, atau `24` game).
- **Saring Sesuai Selera & Budget:** Filter hasil secara langsung berdasarkan **Genre** dan **Rentang Harga** (*Gratis*, *Di bawah $10*, *Di bawah $30*, atau *Di atas $30*).
- **Urutkan Ulang dengan Mulus:** Urutkan daftar rekomendasi berdasarkan *Kecocokan Tertinggi*, *Rating Terbaik*, atau *Harga Terendah* dengan transisi tampilan yang halus.

### 4. Penjelasan Rekomendasi Transparan (*Kenapa Game Ini Cocok?*)
- Setiap kartu rekomendasi memiliki jendela detail interaktif yang menampilkan:
  - **Skor kemiripan** lengkap dengan penjelasan cara membacanya.
  - **Genre & Tag yang selaras** beserta porsi kontribusinya.
  - **Sinopsis game** dengan sorotan kata kunci yang cocok dengan game pilihan Anda.
  - **Tombol Salin Tautan** untuk berbagi hasil pencarian serta **tautan langsung ke Steam Store**.

### 5. Dwibahasa & Nyaman Dipandang
- **Bahasa Indonesia & Inggris (ID / EN):** Seluruh teks antarmuka hingga kalimat penjelasan rekomendasi dapat diubah secara instan tanpa memuat ulang halaman.
- **Mode Gelap & Mode Terang (*Dark / Light Mode*):** Dirancang dengan kontras warna yang ramah mata dan responsif untuk layar desktop maupun ponsel.

---

## Cara Menggunakan LevelFind

1. **Masukkan Game Favorit Anda** di kolom pencarian beranda, atau klik salah satu game pada bagian *Live Catalog Spotlight*.
2. **Tentukan Jumlah Rekomendasi** (`6` hingga `24` game) lalu jelajahi kartu hasil yang menampilkan persentase kemiripan, rating ulasan Steam, harga, dan genre utama.
3. **Gunakan Filter & Pengurutan** di bagian atas daftar hasil untuk menyaring game gratis, menyesuaikan rentang harga, atau memilih genre tertentu.
4. **Klik "Kenapa Game Ini Cocok?"** pada kartu mana pun untuk membaca alasan kecocokannya, melihat sorotan kata kunci sinopsis, atau langsung membuka halamannya di Steam Store.

---

## Cara Kerja Sistem Rekomendasi

LevelFind menggunakan pendekatan **Content-Based Filtering**, artinya rekomendasi dihitung murni dari isi dan karakteristik game, bukan dari riwayat belanja atau data pribadi pengguna. Prosesnya berjalan dalam 4 tahap utama:

1. **Membaca Profil Setiap Game**
   Sistem menganalisis sinopsis singkat, deskripsi lengkap, genre, dan tag komunitas dari **28.919 game Steam**. Label teknis yang tidak mencerminkan *gameplay* (seperti *Steam Cloud* atau *Steam Achievements*) disaring agar analisis tetap fokus pada konten permainan.
2. **Mengukur Kemiripan Konten (TF-IDF & Cosine Similarity)**
   Setiap game diubah menjadi profil kata kunci berbobot menggunakan **TF-IDF**, lalu dibandingkan kesamaannya dengan game pilihan Anda memakai **Cosine Similarity**. Semakin banyak tema, mekanik, genre, dan gaya permainan yang selaras, semakin tinggi skor kemiripannya.
3. **Menjaga Kualitas & Keberagaman Hasil**
   - **Adil terhadap Deskripsi Lengkap:** Game yang memiliki deskripsi sangat singkat diberi penyesuaian bobot agar tidak menggeser game yang informasinya lengkap.
   - **Mencegah Pengulangan Seri:** Jika terdapat beberapa edisi atau sekuel dari judul yang hampir identik (*Deluxe*, *GOTY*, *Remastered*), sistem menyaring duplikatnya agar daftar rekomendasi lebih bervariasi.
   - **Penentu Saat Skor Hampir Sama:** Apabila dua game memiliki tingkat kemiripan yang nyaris identik, game dengan jumlah ulasan positif lebih banyak akan diprioritaskan.
4. **Menyusun Penjelasan Otomatis (Explainable AI)**
   Sistem menelusuri genre, tag, dan kata kunci mana saja yang paling berkontribusi terhadap skor kemiripan, lalu merangkumnya menjadi penjelasan singkat dalam Bahasa Indonesia dan Inggris agar mudah dipahami pengguna.

---

## Memahami Indikator pada Kartu Game

| Tampilan di Kartu | Penjelasan |
| :--- | :--- |
| **Skor Kemiripan ≥ 40%** *(warna emas terang)* | Kecocokan sangat tinggi. Tema, genre, dan gaya permainan sangat selaras dengan game yang Anda cari. |
| **Skor Kemiripan 20% – 39,9%** *(warna emas)* | Kecocokan tinggi dan relevan sebagai alternatif game serupa. |
| **Skor Kemiripan < 20%** *(warna netral)* | Kecocokan sebagian. Cocok untuk eksplorasi game lain yang masih memiliki kemiripan elemen tertentu. |
| **Label *Hanya Genre & Tag*** | Game yang Anda cari atau game rekomendasi memiliki deskripsi yang sangat singkat di Steam, sehingga pencocokan hanya mengandalkan kesamaan genre dan tag. |
| **Label *Skor Serupa*** | Beberapa rekomendasi teratas memiliki tingkat kemiripan yang nyaris sama (selisih sangat tipis), sehingga semuanya layak dipertimbangkan secara setara. |
| **Ikon Bintang (contoh: ★ 97%)** | Persentase ulasan positif dari pemain di Steam. Arahkan kursor atau buka detail game untuk melihat kategori ulasan lengkap beserta jumlah pengulasnya. |

---

## Ringkasan Teknologi

LevelFind dibangun menggunakan **Python (Flask)** dan **Scikit-Learn** untuk mesin rekomendasi TF-IDF/Cosine Similarity, dipadukan dengan antarmuka **HTML, CSS, dan JavaScript** yang responsif serta dideploy pada **Vercel**.

- **Integritas Artefak Model:** Seluruh berkas model (`.pkl`) diverifikasi terlebih dahulu menggunakan digest **SHA-256** (`models/checksums.sha256`) dan dimuat lewat deserialisasi terbatas sebelum digunakan untuk inferensi.
- **Ketersediaan API JSON:** Selain antarmuka web, backend juga menyediakan endpoint `GET` / `POST` `/api/recommend` untuk mengambil daftar rekomendasi beserta rincian penjelasan XAI dalam format JSON.

---

## Lisensi

Proyek ini dirilis di bawah lisensi **MIT License**. Lihat berkas [LICENSE](LICENSE) untuk rincian lengkap.

---

*Dikembangkan oleh [Farhan Ramdani](https://github.com/Farhanrhm) sebagai proyek Tugas Akhir Sistem Rekomendasi Game PC Berbasis Web.*
