# web-app-dicom-viewer

This application previews DICOM files (`.dcm`), medical images and their metadata, in ownCloud Web. It renders images with [cornerstone3D](https://www.cornerstonejs.org/) and decodes uncompressed and compressed transfer syntaxes, including JPEG, JPEG-LS, JPEG 2000 and RLE.

## Features

- Zoom, rotate, flip and invert the image, with a reset button and fullscreen mode.
- Key metadata (patient name and birth date, institution, instance creation time) is shown over the image.
- The full metadata opens in a sidebar on request.
- The layout adapts to the screen size.

## Requirements

The app is built against `@ownclouders/web-pkg` 13 and tested with the current oCIS rolling release.

oCIS currently reports `.dcm` files as `application/octet-stream`. Recent versions of Web only open a file in a viewer when its MIME type matches one the app registered, and this app registers `application/dicom`. Until oCIS detects `.dcm` files as `application/dicom`, those versions show "This file type is not supported by DICOM Viewer". For the same reason, the e2e tests of this app are skipped in CI.

## Content Security Policy (CSP)

The viewer decodes compressed images with WebAssembly in web workers. The workers are loaded from the app's own folder, so `'self'` covers them, but compiling WebAssembly needs `'wasm-unsafe-eval'` in `script-src`:

```yaml
directives:
  script-src:
    - "'self'"
    - "'unsafe-inline'"
    - "'wasm-unsafe-eval'"
```

`'unsafe-eval'` is not needed.

## Test data

The e2e tests use `MR_small.dcm` and `MR_small_jpeg_ls_lossless.dcm` from [pydicom](https://github.com/pydicom/pydicom), which are MIT licensed. They live in `support/filesForUpload/`.

## History

This app was developed in [owncloud/web-app-dicom-viewer](https://github.com/owncloud/web-app-dicom-viewer), which is now archived. Its last release there was 1.0.1, and its [CHANGELOG.md](https://github.com/owncloud/web-app-dicom-viewer/blob/main/CHANGELOG.md) covers the history up to that release.
