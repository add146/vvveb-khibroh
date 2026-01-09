/*
Copyright 2017 Ziadin Givan

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

   http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

https://github.com/givanz/Vvvebjs
*/

Vvveb.Gui.download =
  function () {
    let assets = [];
    let addedUrls = new Set(); // Prevent duplicates

    function addUrl(url, href, binary, type) {
      // Skip external URLs and editor-related files
      if (href.indexOf('://') > 0 && !href.includes(window.location.origin)) {
        return; // Skip external CDN resources
      }
      if (href.includes('vvvebjs-editor') || href.includes('builder')) {
        return; // Skip editor files
      }
      // Skip duplicates
      if (addedUrls.has(href)) {
        return;
      }
      addedUrls.add(href);
      assets.push({ url, href, binary, type });
    }

    function getFileType(href, defaultType) {
      let ext = href.split('.').pop().toLowerCase().split('?')[0];

      // CSS files
      if (ext === 'css') return 'css';

      // JS files
      if (ext === 'js') return 'js';

      // Font files
      if (['woff', 'woff2', 'ttf', 'otf', 'eot'].includes(ext)) return 'fonts';

      // Video files
      if (['mp4', 'webm', 'ogg', 'mov', 'avi'].includes(ext)) return 'video';

      // Image files
      if (['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'ico', 'bmp'].includes(ext)) {
        // Check if it's in media folder
        if (href.includes('media/') || href.includes('/media')) return 'media';
        return 'img';
      }

      return defaultType;
    }

    let html = Vvveb.Builder.frameHtml;

    // Stylesheets
    html.querySelectorAll("link[href$='.css']", html).forEach(function (e, i) {
      addUrl(e.href, e.getAttribute("href"), false, 'css');
    });

    // Javascripts
    html.querySelectorAll("script[src$='.js']", html).forEach(function (e, i) {
      addUrl(e.src, e.getAttribute("src"), false, 'js');
    });

    // Images
    html.querySelectorAll("img[src]", html).forEach(function (e, i) {
      let src = e.getAttribute("src");
      if (!src.startsWith('data:') && !src.startsWith('http')) {
        let type = getFileType(src, 'img');
        addUrl(e.src, src, true, type);
      }
    });

    // Videos
    html.querySelectorAll("video source[src], video[src]", html).forEach(function (e, i) {
      let src = e.getAttribute("src");
      if (src && !src.startsWith('data:') && !src.startsWith('http')) {
        addUrl(new URL(src, window.location.href).href, src, true, 'video');
      }
    });

    // Favicon
    html.querySelectorAll("link[rel*='icon']", html).forEach(function (e, i) {
      let href = e.getAttribute("href");
      if (href && !href.startsWith('data:') && !href.startsWith('http')) {
        addUrl(e.href, href, true, 'root'); // Keep favicon at root
      }
    });

    // Background images in style attributes
    html.querySelectorAll("[style*='background']", html).forEach(function (e, i) {
      let style = e.getAttribute("style");
      let match = style.match(/url\(['"]?([^'")\s]+)['"]?\)/);
      if (match && match[1] && !match[1].startsWith('data:') && !match[1].startsWith('http')) {
        let type = getFileType(match[1], 'img');
        addUrl(new URL(match[1], window.location.href).href, match[1], true, type);
      }
    });

    let zip = new JSZip();
    let promises = [];

    for (let i in assets) {
      let asset = assets[i];
      let url = asset.url;
      let href = asset.href;
      let binary = asset.binary;
      let type = asset.type;

      let filename = href.substring(href.lastIndexOf('/') + 1).split('?')[0];

      // Determine folder based on type (matching export folder structure)
      let newPath = '';
      switch (type) {
        case 'css': newPath = 'css'; break;
        case 'js': newPath = 'js'; break;
        case 'img': newPath = 'img'; break;
        case 'fonts': newPath = 'fonts'; break;
        case 'media': newPath = 'media'; break;
        case 'video': newPath = 'video'; break;
        case 'root': newPath = ''; break; // Keep at root (e.g., favicon)
        default: newPath = 'assets'; break;
      }

      promises.push(new Promise((resolve, reject) => {
        let request = new XMLHttpRequest();
        request.open('GET', url);
        if (binary) {
          request.responseType = 'blob';
        } else {
          request.responseType = 'text';
        }

        request.onload = function () {
          if (request.status === 200) {
            resolve({ url, href, filename, path: newPath, binary, type, data: request.response, status: request.status });
          } else {
            console.error('Error loading: ' + url);
            resolve({ status: request.status });
          }
        };

        request.onerror = function () {
          console.error('Network error loading: ' + url);
          resolve({ status: 0 });
        };

        try {
          request.send();
        } catch (error) {
          console.error(error);
          resolve({ status: 0 });
        }
      }));
    }

    Promise.all(promises).then((data) => {
      let html = Vvveb.Builder.getHtml();

      for (let i in data) {
        let file = data[i];
        let folder = zip;

        if (file.status == 200 && file.data) {
          if (file.path) {
            folder = zip.folder(file.path);
          }

          // Create new URL path
          let newUrl = (file.path ? file.path + "/" : "") + file.filename;

          // Replace old href with new clean path in HTML
          html = html.split(file.href).join(newUrl);

          folder.file(file.filename, file.data, { base64: file.binary });
        }
      }

      // Always save as index.html at root
      zip.file("index.html", html);

      zip.generateAsync({ type: "blob" })
        .then(function (content) {
          // Save with .zip extension
          let zipName = (Vvveb.FileManager.getPageData("title") || "static-website") + ".zip";
          saveAs(content, zipName);
        });
    }).catch((error) => {
      console.log(error)
    })
  };
