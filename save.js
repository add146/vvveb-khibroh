const express = require('express');
const app = express();
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const archiver = require('archiver');

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    let mediaPath = req.body.mediaPath || 'media';
    mediaPath = mediaPath.replace(/\.\./g, '').replace(/[^\/\\a-zA-Z0-9\-\._]/g, '');
    const uploadDir = path.join(__dirname, mediaPath);

    // Create directory if it doesn't exist
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    // Sanitize filename
    let fileName = file.originalname
      .replace(/\?.*$/, '')
      .replace(/\.{2,}/g, '')
      .replace(/[^a-zA-Z0-9\-\._]/g, '');
    cb(null, fileName);
  }
});

const uploadAllowExtensions = ['ico', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'];

const upload = multer({
  storage: storage,
  fileFilter: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase().slice(1);
    if (uploadAllowExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('File type not allowed!'), false);
    }
  }
});

app.use(express.json({ limit: "200mb" }));
const PAGES_FILE = path.join(__dirname, 'pages.json');

// Get all pages
app.get('/get-pages', (req, res) => {
  if (fs.existsSync(PAGES_FILE)) {
    try {
      const pages = JSON.parse(fs.readFileSync(PAGES_FILE, 'utf8'));
      res.json(pages);
    } catch (err) {
      console.error(err);
      res.json({});
    }
  } else {
    res.json({});
  }
});

// Save a new page entry
app.post('/save-page-entry', (req, res) => {
  const { name, data } = req.body;
  if (!name || !data) {
    return res.status(400).send('Missing name or data');
  }

  // Sanitize paths in data - replace spaces with dashes
  const sanitizePath = (p) => p ? p.replace(/%20/g, '-').replace(/ /g, '-') : p;
  if (data.url) data.url = sanitizePath(data.url);
  if (data.file) data.file = sanitizePath(data.file);

  // Also sanitize the name key
  const sanitizedName = sanitizePath(name);

  let pages = {};
  if (fs.existsSync(PAGES_FILE)) {
    try {
      pages = JSON.parse(fs.readFileSync(PAGES_FILE, 'utf8'));
    } catch (err) {
      console.error(err);
    }
  }

  pages[sanitizedName] = data;

  try {
    fs.writeFileSync(PAGES_FILE, JSON.stringify(pages, null, 2));
    res.send('Page entry saved');
  } catch (err) {
    res.status(500).send('Error saving page entry');
  }
});

// Delete a page (file + pages.json entry)
app.post('/delete-page', (req, res) => {
  let { name, file } = req.body;

  if (!name && !file) {
    return res.status(400).send('Missing page name or file');
  }

  // Sanitize paths
  const sanitizePath = (p) => p ? p.replace(/%20/g, '-').replace(/ /g, '-') : p;
  if (name) name = sanitizePath(name);
  if (file) file = sanitizePath(file);

  let result = { deleted: false, messages: [] };

  // Remove from pages.json
  if (name && fs.existsSync(PAGES_FILE)) {
    try {
      let pages = JSON.parse(fs.readFileSync(PAGES_FILE, 'utf8'));
      if (pages[name]) {
        delete pages[name];
        fs.writeFileSync(PAGES_FILE, JSON.stringify(pages, null, 2));
        result.messages.push('Page entry removed from list');
        result.deleted = true;
      }
    } catch (err) {
      result.messages.push('Error removing page entry: ' + err.message);
    }
  }

  // Delete file
  if (file) {
    const filePath = path.join(__dirname, file.replace(/[^\/\\a-zA-Z0-9\-\._]/g, ''));
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
        result.messages.push('File deleted: ' + file);
        result.deleted = true;

        // Try to remove parent folder if empty
        const parentDir = path.dirname(filePath);
        if (parentDir !== __dirname) {
          const remaining = fs.readdirSync(parentDir);
          if (remaining.length === 0) {
            fs.rmdirSync(parentDir);
            result.messages.push('Empty folder removed');
          }
        }
      } catch (err) {
        result.messages.push('Error deleting file: ' + err.message);
      }
    } else {
      result.messages.push('File not found: ' + file);
    }
  }

  if (result.deleted) {
    res.send(result.messages.join('. '));
  } else {
    res.status(404).send('Nothing to delete. ' + result.messages.join('. '));
  }
});
app.use(express.static("./"));
app.use(bodyParser.urlencoded({
  extended: true,
  limit: "200mb"
}));
/*
// allow cors
app.use(function(req, res, next) {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
  next();
});
*/
function sanitizeFileName(file, allowedExtension = 'html') {
  const basename = path.basename(file);
  const disallow = ['.htaccess', 'passwd'];
  if (disallow.includes(basename)) {
    console.error('Filename not allowed!');
    return '';
  }

  // sanitize, remove double dot .. and remove get parameters if any
  // First, replace spaces with dashes
  file = file.replace(/%20/g, '-').replace(/ /g, '-');
  // Then remove other invalid characters
  file = file.replace(/\?.*$/, '')
    .replace(/\.{2,}/g, '')
    .replace(/[^\/\\a-zA-Z0-9\-\._]/g, '');

  if (file) {
    file = path.join(__dirname, file);
  } else {
    return '';
  }

  // allow only specified extension
  if (allowedExtension) {
    const ext = path.extname(file);
    if (ext) {
      file = file.slice(0, -ext.length);
    }
    file = `${file}.${allowedExtension}`;
  }

  return file;
}

app.post('/save.php', (req, res) => {
  let { file, action, startTemplateUrl, html } = req.body;

  // Handle delete action
  if (action === 'delete' || req.query.action === 'delete') {
    file = sanitizeFileName(file);
    if (!file) {
      return res.json({ success: false, message: 'Invalid file' });
    }

    try {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);

        // Try to remove parent folder if empty
        const parentDir = path.dirname(file);
        if (parentDir !== __dirname) {
          try {
            const remaining = fs.readdirSync(parentDir);
            if (remaining.length === 0) {
              fs.rmdirSync(parentDir);
            }
          } catch (e) { }
        }

        // Also remove from pages.json
        const pageName = path.basename(file, '.html');
        if (fs.existsSync(PAGES_FILE)) {
          try {
            let pages = JSON.parse(fs.readFileSync(PAGES_FILE, 'utf8'));
            // Try to find and delete by various keys
            for (let key of Object.keys(pages)) {
              if (pages[key].file === file.replace(__dirname + path.sep, '').replace(/\\/g, '/') ||
                pages[key].file === file.replace(__dirname + '/', '').replace(/\\/g, '/') ||
                key === pageName) {
                delete pages[key];
                break;
              }
            }
            fs.writeFileSync(PAGES_FILE, JSON.stringify(pages, null, 2));
          } catch (e) {
            console.error('Error updating pages.json:', e);
          }
        }

        return res.json({ success: true, message: 'File deleted!' });
      } else {
        return res.json({ success: false, message: 'File not found' });
      }
    } catch (err) {
      console.error(err);
      return res.json({ success: false, message: 'Error deleting: ' + err.message });
    }
  }

  // Handle save action (default)
  let result = "Error saving file!";
  file = sanitizeFileName(file);

  if (file) {
    try {
      // Create directory recursively if it doesn't exist
      const dir = path.dirname(file);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      // If HTML is missing (new page creation), use default template
      if (!html) {
        const templatePath = path.join(__dirname, 'demo/landing/index.html');
        if (fs.existsSync(templatePath)) {
          html = fs.readFileSync(templatePath, 'utf8');

          // Adjust <base href> for correct asset loading
          // We point to demo/landing because the default template relies on assets in that folder
          const assetDir = path.join(__dirname, 'demo/landing');
          const relativePath = path.relative(path.dirname(file), assetDir).replace(/\\/g, '/');
          const baseHref = relativePath ? relativePath + '/' : '';

          if (html.includes('<base href=')) {
            html = html.replace(/<base href="[^"]*">/, `<base href="${baseHref}">`);
          } else {
            html = html.replace('<head>', `<head>\n<base href="${baseHref}">`);
          }
        } else {
          html = '<!DOCTYPE html><html><head><title>New Page</title></head><body><h1>New Page</h1></body></html>';
        }
      }

      fs.writeFileSync(file, html);
      result = "File saved!";
    } catch (err) {
      console.error(err);
      result = "Error saving file: " + err.message;
    }
  }

  res.send(result);
});

// Upload endpoint
app.post('/upload.php', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(500).send('No file uploaded or file type not allowed!');
  }

  let mediaPath = req.body.mediaPath || 'media';
  mediaPath = mediaPath.replace(/\.\./g, '').replace(/[^\/\\a-zA-Z0-9\-\._]/g, '');

  if (req.body.onlyFilename) {
    res.send(req.file.filename);
  } else {
    res.send(mediaPath + '/' + req.file.filename);
  }
});

// Export ZIP endpoint - downloads the export folder as ZIP
app.get('/export-zip', (req, res) => {
  const exportDir = path.join(__dirname, 'export');

  // Check if export folder exists
  if (!fs.existsSync(exportDir)) {
    return res.status(404).send('Export folder not found. Please create it first.');
  }

  // Set headers for ZIP download
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename=static-website.zip');

  // Create ZIP archive
  const archive = archiver('zip', {
    zlib: { level: 9 } // Maximum compression
  });

  // Handle errors
  archive.on('error', function (err) {
    res.status(500).send('Error creating ZIP: ' + err.message);
  });

  // Pipe archive to response
  archive.pipe(res);

  // Add the export folder contents to ZIP
  archive.directory(exportDir, false);

  // Finalize the archive
  archive.finalize();
});

// Export full website - creates a complete standalone website folder
app.post('/export-full-website', (req, res) => {
  let { html, projectName } = req.body;
  const baseExportDir = path.join(__dirname, 'exported-websites');

  if (!html) {
    return res.status(400).send('No HTML content provided');
  }

  // Sanitize project name - only allow alphanumeric, dash, underscore
  if (!projectName) {
    projectName = 'my-website';
  } else {
    projectName = projectName.replace(/[^a-zA-Z0-9\-\_]/g, '').toLowerCase();
    if (!projectName) projectName = 'my-website';
  }

  const projectDir = path.join(baseExportDir, projectName);
  const sourceAssets = path.join(__dirname, 'demo', 'landing');

  try {
    // Create project folder
    if (!fs.existsSync(projectDir)) {
      fs.mkdirSync(projectDir, { recursive: true });
    }

    // Fix HTML content for export
    // 1. Remove <base> tag so relative paths work from root
    html = html.replace(/<base href="[^"]+">/g, "");

    // 2. Fix paths that traverse up directories (e.g. ../../media -> media)
    html = html.replace(/\.\.\/\.\.\/media\//g, "media/");
    html = html.replace(/\.\.\/media\//g, "media/");

    // 3. Fix potential ../img if used
    html = html.replace(/\.\.\/img\//g, "img/");
    html = html.replace(/\.\.\/css\//g, "css/");
    html = html.replace(/\.\.\/js\//g, "js/");

    // Save HTML as index.html
    fs.writeFileSync(path.join(projectDir, 'index.html'), html);

    // Copy asset folders
    const assetFolders = ['css', 'js', 'fonts', 'img', 'video'];
    assetFolders.forEach(folder => {
      const srcFolder = path.join(sourceAssets, folder);
      const destFolder = path.join(projectDir, folder);
      if (fs.existsSync(srcFolder)) {
        copyFolderSync(srcFolder, destFolder);
      }
    });

    // Copy favicon if exists
    const faviconSrc = path.join(sourceAssets, 'favicon.ico');
    if (fs.existsSync(faviconSrc)) {
      fs.copyFileSync(faviconSrc, path.join(projectDir, 'favicon.ico'));
    }

    // Copy media folder if exists (uploaded images)
    const mediaSrc = path.join(__dirname, 'media');
    if (fs.existsSync(mediaSrc)) {
      copyFolderSync(mediaSrc, path.join(projectDir, 'media'));
    }

    res.send(`Website exported to: exported-websites/${projectName}/`);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error exporting website: ' + err.message);
  }
});

// Helper function to copy folder recursively
function copyFolderSync(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }

  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (let entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyFolderSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// Download exported website as ZIP
app.get('/download-website/:projectName', (req, res) => {
  const projectName = req.params.projectName.replace(/[^a-zA-Z0-9\-\_]/g, '');
  const projectDir = path.join(__dirname, 'exported-websites', projectName);

  if (!fs.existsSync(projectDir)) {
    return res.status(404).send('Project not found');
  }

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename=${projectName}.zip`);

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('error', err => res.status(500).send('Error: ' + err.message));
  archive.pipe(res);
  archive.directory(projectDir, false);
  archive.finalize();
});

// List exported websites
app.get('/exported-websites-list', (req, res) => {
  const baseDir = path.join(__dirname, 'exported-websites');

  if (!fs.existsSync(baseDir)) {
    return res.json({ projects: [] });
  }

  try {
    const projects = fs.readdirSync(baseDir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => ({
        name: d.name,
        downloadUrl: '/download-website/' + d.name
      }));
    res.json({ projects });
  } catch (err) {
    res.json({ projects: [] });
  }
});

app.listen(8080, () => {
  console.log('Started');
});
