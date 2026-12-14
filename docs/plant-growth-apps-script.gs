/**
 * Smart Greenhouse - upload foto pertumbuhan tanaman.
 *
 * Upload:
 *   Folder utama / Minggu YYYY-MM-DD / foto
 *
 * Jalankan testDriveAccess() sekali sebelum deploy agar izin Drive diberikan.
 */

const FOLDER_ID = '1isddQUXy09dtEpdhn6d1XLTimFHuOcvt';
const FIREBASE_API_KEY = 'AIzaSyC1ox01jTx12i9-jBFZ3JaYVgnBfcYOjA0';
const SCRIPT_VERSION = 'folder-v8-local-admin-uid';

function testDriveAccess() {
  const folder = DriveApp.getFolderById(FOLDER_ID);
  Logger.log('Akses folder berhasil: ' + folder.getName());
}

function testWeekFolder() {
  const rootFolder = DriveApp.getFolderById(FOLDER_ID);
  const weekFolder = findOrCreateFolder(rootFolder, 'Minggu 2026-12-14');
  Logger.log('Folder minggu berhasil: ' + weekFolder.getName());
  Logger.log('ID folder: ' + weekFolder.getId());
  Logger.log('URL folder: ' + weekFolder.getUrl());
}

function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'image') {
    return readImage(e.parameter.fileId);
  }
  return jsonResponse({
    ok: true,
    service: 'smart-greenhouse-plant-growth-upload',
    version: SCRIPT_VERSION,
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('Data upload kosong.');
    }

    const payload = JSON.parse(e.postData.contents);
    authorizeFirebaseUser(payload.token);
    if (payload.action === 'delete') {
      trashFile(payload.fileId);
      return jsonResponse({ ok: true, deleted: true });
    }
    validatePayload(payload);

    const bytes = Utilities.base64Decode(payload.data);
    if (bytes.length > 8 * 1024 * 1024) {
      throw new Error('Ukuran foto maksimal 8 MB.');
    }

    const rootFolder = DriveApp.getFolderById(FOLDER_ID);
    const weekFolder = findOrCreateFolder(rootFolder, 'Minggu ' + payload.weekId);
    const filename = [
      sanitizeName(payload.zoneId),
      sanitizeName(payload.plantId),
      sanitizeName(payload.weekId),
      sanitizeName(payload.filename),
    ].join('_');

    const file = weekFolder.createFile(
      Utilities.newBlob(bytes, payload.mimeType, filename),
    );

    let sharingWarning = '';
    try {
      file.setSharing(
        DriveApp.Access.ANYONE_WITH_LINK,
        DriveApp.Permission.VIEW,
      );
    } catch (sharingError) {
      sharingWarning =
        'Foto tersimpan, tetapi akses publik otomatis gagal. ' +
        'Atur folder/file sebagai Anyone with the link: Viewer.';
    }

    return jsonResponse({
      ok: true,
      fileId: file.getId(),
      folderId: weekFolder.getId(),
      folderName: weekFolder.getName(),
      folderUrl: weekFolder.getUrl(),
      url: 'https://drive.google.com/uc?export=view&id=' + file.getId(),
      thumbnailUrl:
        'https://drive.usercontent.google.com/download?id=' +
        encodeURIComponent(file.getId()) +
        '&export=view',
      fileUrl: file.getUrl(),
      warning: sharingWarning,
    });
  } catch (error) {
    return jsonResponse({
      ok: false,
      error: error && error.message ? error.message : 'Upload foto gagal.',
    });
  }
}

function readImage(fileId) {
  if (!fileId || !/^[a-zA-Z0-9_-]{10,}$/.test(String(fileId))) {
    return jsonResponse({ ok: false, error: 'ID file Drive tidak valid.' });
  }
  try {
    const file = getGrowthFile(fileId);
    const mimeType = file.getMimeType();
    if (!/^image\//.test(mimeType)) {
      throw new Error('File bukan gambar pertumbuhan.');
    }
    const blob = file.getBlob();
    return jsonResponse({
      ok: true,
      mimeType: mimeType,
      data: Utilities.base64Encode(blob.getBytes()),
    });
  } catch (error) {
    return jsonResponse({
      ok: false,
      error: error && error.message ? error.message : 'Foto tidak dapat dibaca.',
    });
  }
}

function authorizeFirebaseUser(idToken) {
  if (!idToken) {
    throw new Error('Token Firebase tidak ditemukan.');
  }

  const url =
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' +
    encodeURIComponent(FIREBASE_API_KEY);
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ idToken: idToken }),
    muteHttpExceptions: true,
  });
  const data = JSON.parse(response.getContentText() || '{}');

  if (
    response.getResponseCode() !== 200 ||
    !data.users ||
    !data.users.length ||
    data.users[0].localId !== getAdminUid()
  ) {
    throw new Error('Hanya admin yang boleh mengunggah foto.');
  }
}

function getAdminUid() {
  const uid = PropertiesService.getScriptProperties().getProperty('ADMIN_UID');
  if (!uid) {
    throw new Error('Properti Script ADMIN_UID belum diatur.');
  }
  return uid;
}

function validatePayload(payload) {
  [
    'token',
    'zoneId',
    'plantId',
    'weekId',
    'filename',
    'mimeType',
    'data',
  ].forEach(function (field) {
    if (
      payload[field] === undefined ||
      payload[field] === null ||
      payload[field] === ''
    ) {
      throw new Error('Field ' + field + ' wajib diisi.');
    }
  });

  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(String(payload.zoneId))) {
    throw new Error('ID zona tidak valid.');
  }
  if (!/^plant-[1-6]$/.test(String(payload.plantId))) {
    throw new Error('ID tanaman tidak valid.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(payload.weekId))) {
    throw new Error('Tanggal minggu harus berformat YYYY-MM-DD.');
  }
  if (!/^image\//.test(String(payload.mimeType))) {
    throw new Error('File harus berupa gambar.');
  }
  if (String(payload.filename).length > 150) {
    throw new Error('Nama file terlalu panjang.');
  }
}

function trashFile(fileId) {
  if (!fileId || !/^[a-zA-Z0-9_-]{10,}$/.test(String(fileId))) {
    throw new Error('ID file Drive tidak valid.');
  }
  getGrowthFile(fileId).setTrashed(true);
}

function getGrowthFile(fileId) {
  const file = DriveApp.getFileById(String(fileId));
  const queue = [];
  const seen = {};
  const parents = file.getParents();
  while (parents.hasNext()) queue.push(parents.next());

  while (queue.length) {
    const folder = queue.shift();
    const folderId = folder.getId();
    if (folderId === FOLDER_ID) return file;
    if (seen[folderId]) continue;
    seen[folderId] = true;
    const ancestors = folder.getParents();
    while (ancestors.hasNext()) queue.push(ancestors.next());
  }

  throw new Error('File bukan bagian dari folder pertumbuhan.');
}

function findOrCreateFolder(parent, name) {
  const folders = parent.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : parent.createFolder(name);
}

function sanitizeName(value) {
  return String(value)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 150);
}

function jsonResponse(value) {
  return ContentService
    .createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
