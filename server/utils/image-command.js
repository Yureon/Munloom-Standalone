'use strict';
// Windows ships an unrelated disk-management convert.exe. ImageMagick 7 uses
// magick.exe there; deployed Unix images retain their existing convert command.
function defaultImageMagickExecutable(platform=process.platform) { return platform==='win32'?'magick':'convert'; }
module.exports={defaultImageMagickExecutable};
