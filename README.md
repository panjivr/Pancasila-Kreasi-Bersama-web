# Pancasila Event Control

Aplikasi pengendali event untuk mengatur rundown, timer panggung, pesan presenter, dan naskah moderator. Setiap event memiliki tautan terpisah untuk master, stage manager, call timer, presenter, timer, moderator, dan jam. Perubahan disinkronkan secara langsung melalui server.

## Menjalankan

Diperlukan Node.js 20 atau lebih baru.

```sh
npm start
```

Buka `http://localhost:3000`, buat event, lalu simpan tautan master. Bagikan tautan perangkat yang sesuai melalui panel master. Untuk akses dari perangkat lain, jalankan aplikasi pada server yang bisa diakses perangkat tersebut. Port dapat diatur dengan `PORT`.

Saat berjalan lokal, data disimpan di `data/rooms.json` pada server (atau lokasi yang ditentukan melalui `DATA_FILE`). Di Vercel, data disimpan dalam private Blob yang terhubung ke proyek. Gunakan penyimpanan yang persisten dan buat cadangan file tersebut saat menjalankan di hosting; penyimpanan sementara pada platform serverless tidak cocok. Tautan berisi kunci akses: simpan secara rahasia, khususnya tautan master. Gunakan HTTPS untuk penggunaan melalui internet.

## Fitur

- Edit rundown, impor CSV (waktu, sesi, pembicara, durasi menit), simpan dan muat proyek JSON.
- Mulai, jeda, reset, pindah sesi, tambah atau kurangi waktu; hitung mundur tetap berjalan saat perangkat terputus.
- Pesan cepat dan pesan bebas, tampilan presenter, layar timer, stage manager, call timer, jam, dan moderator.
- Draft dan penayangan naskah moderator, serta kilat perhatian untuk angka atau pesan pada layar perangkat.
- Sinkronisasi langsung antarperangkat yang terhubung ke server yang sama.

Tautan stage dan call dapat mengendalikan timer. Tautan moderator dapat mengelola naskah. Aplikasi belum menyediakan pengaturan kepemilikan kontrol, atau pencabutan tautan; buat event baru jika tautan bocor.

## Koneksi langsung di lokasi acara

Untuk mengurangi jeda di jaringan lokal, jalankan `npm start` pada komputer operator dan hubungkan komputer operator serta perangkat TV ke jaringan lokal yang sama. Buka alamat `http://ALAMAT-IP-OPERATOR:3000` dari browser, buat event, lalu buka tautan Matador pada TV. Server harus tetap menyala selama acara. Pastikan jaringan dan firewall mengizinkan akses ke port tersebut. Koneksi lokal menggunakan streaming langsung; koneksi situs Vercel tetap menggunakan pembacaan berkala.
