// Company branding for payslips: the ONE place to change the name and logo.
// Set VITE_COMPANY_NAME and VITE_COMPANY_LOGO in client/.env (see README), or replace the default logo file.
// The logo can be SVG, PNG or JPG; it is converted to a PNG in the browser because PDFs need a raster image.
export const brand = {
  companyName: import.meta.env.VITE_COMPANY_NAME || "PayrollPro",
  logoUrl: import.meta.env.VITE_COMPANY_LOGO || "/payroll-logo-trimmed.svg",
  // PDF colours (RGB): dark navy text/headers and the gold accent from the app theme
  navy: [13, 26, 51],
  gold: [245, 166, 35],
};

let logoPromise;

// Resolves to { data: "data:image/png;base64,...", width, height } or null when the logo cannot be loaded
// (the payslip is then made without it). Cached after the first load.
export const loadLogo = (url = brand.logoUrl) => {
  logoPromise ??= new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const w = img.naturalWidth || 118;
        const h = img.naturalHeight || 140;
        const scale = Math.max(1, Math.min(4, 600 / Math.max(w, h))); // crisp when printed, still small
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({ data: canvas.toDataURL("image/png"), width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  return logoPromise;
};
