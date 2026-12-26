// qrcode.react has two components: QRCodeSVG, which the app uses, and QRCodeCanvas, which it does not. The bundler cannot
// see that the canvas one has no side effects, so it shipped with every QR code. This removes it and its export, so an
// import of QRCodeCanvas fails the build. src/qrSvgOnly.test.ts fails if a library update no longer matches.
export const dropQrCanvas = (code: string) =>
  code.replace(/var QRCodeCanvas = [\s\S]*?(?=var QRCodeSVG = )/, '').replace(/\bQRCodeCanvas,\s*/, '');
