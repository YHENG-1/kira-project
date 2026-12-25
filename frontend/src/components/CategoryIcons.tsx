import React from "react";

export type KiraSvg = (props: React.SVGProps<SVGSVGElement>) => React.JSX.Element;

export const SvgCurrentAssets: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCurrentAssets" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13 5c0 1.105-2.462 2-5.5 2S2 6.105 2 5m11 0c0-1.105-2.462-2-5.5-2S2 3.895 2 5m11 0v1.5M2 5v12c0 1.105 2.462 2 5.5 2m0-8q-.253 0-.5-.008C4.197 10.9 2 10.043 2 9m5.5 6C4.462 15 2 14.105 2 13m20-1.5c0 1.105-2.462 2-5.5 2s-5.5-.895-5.5-2m11 0c0-1.105-2.462-2-5.5-2s-5.5.895-5.5 2m11 0V19c0 1.105-2.462 2-5.5 2s-5.5-.895-5.5-2v-7.5m11 3.75c0 1.105-2.462 2-5.5 2s-5.5-.895-5.5-2" />
  </svg>
);
export const SvgCurrentLiabilities: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCurrentLiabilities" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5 9.5v5m10-5V13c0 1 1.268 1.496 2 1.5.75 0 2-.5 2-1.5V9.5M2 8.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 19 4.08 19 5.2 19h13.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 17.48 22 16.92 22 15.8V8.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 5 19.92 5 18.8 5H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 6.52 2 7.08 2 8.2M12.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0" />
  </svg>
);
export const SvgPreferredStock: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPreferredStock" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6.5 20H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-1.5M12 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6m0 0h.021L8.83 22.193 6 19.364l3.02-3.02M12 19l3.193 3.193 2.828-2.829-3.02-3.02M9 6h6M7 9.5h10" />
  </svg>
);
export const SvgRevenue: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgRevenue" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.5 6.5h.01M14 9h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6V8m0 7h-2m2 0v1m9.757-10.8v4.475c0 .489 0 .733-.055.963a2 2 0 0 1-.24.579c-.123.201-.296.374-.642.72l-7.668 7.669c-1.189 1.188-1.783 1.782-2.468 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108M18 6.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" />
  </svg>
);
export const SvgProductCosts: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgProductCosts" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 6a4 4 0 0 0-8 0m6 5h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6v-1m0 7h-2m2 0v1m-8.408-7.648-.6 6.4c-.17 1.82-.256 2.73.046 3.432a3 3 0 0 0 1.32 1.45C5.03 22 5.944 22 7.771 22h8.458c1.828 0 2.742 0 3.413-.366a3 3 0 0 0 1.32-1.45c.302-.702.217-1.612.046-3.432l-.6-6.4c-.144-1.537-.216-2.305-.561-2.886a3 3 0 0 0-1.292-1.176C17.945 6 17.173 6 15.629 6H8.371c-1.543 0-2.315 0-2.925.29a3 3 0 0 0-1.292 1.176c-.346.581-.418 1.35-.562 2.886" />
  </svg>
);
export const SvgGeneral: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgGeneral" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 8V4.5c0-.831 0-1.247-.175-1.503a1 1 0 0 0-.657-.42c-.306-.052-.683.122-1.438.47L4.858 7.143c-.673.31-1.01.466-1.257.707a2 2 0 0 0-.487.76C3 8.936 3 9.307 3 10.048V15m13.5-.5h.01M3 11.2v6.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 21 5.08 21 6.2 21h11.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C21 19.48 21 18.92 21 17.8v-6.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C19.48 8 18.92 8 17.8 8H6.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C3 9.52 3 10.08 3 11.2m14 3.3a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" />
  </svg>
);
export const SvgOtherIncome: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgOtherIncome" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="M12 2a10 10 0 0 1 8.09 4.122L12 12z" /><path d="M21.542 9c.298.947.458 1.955.458 3 0 5.523-4.477 10-10 10S2 17.523 2 12c0-4.477 2.943-8.268 7-9.542" /></g>
  </svg>
);
export const SvgGround: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgGround" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5 13h3M2 9l2 1 1.27-3.812c.263-.787.394-1.18.637-1.471a2 2 0 0 1 .803-.578C7.062 4 7.477 4 8.306 4h7.388c.829 0 1.244 0 1.596.139a2 2 0 0 1 .803.578c.243.29.374.684.636 1.471L20 10l2-1m-6 4h3M6.8 10h10.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C22 12.28 22 13.12 22 14.8v2.7c0 .465 0 .697-.038.89a2 2 0 0 1-1.572 1.572c-.193.038-.425.038-.89.038H19a2 2 0 0 1-2-2 .5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5 2 2 0 0 1-2 2h-.5c-.465 0-.697 0-.89-.038a2 2 0 0 1-1.572-1.572C2 18.197 2 17.965 2 17.5v-2.7c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C4.28 10 5.12 10 6.8 10" />
  </svg>
);
export const SvgAccounting01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgAccounting01" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeWidth={1.5}><path strokeLinejoin="round" d="M3 7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C5.28 3 6.12 3 7.8 3h8.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C21 5.28 21 6.12 21 7.8v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2z" /><path d="M3 15.5h18M3 8.5h18M7 7v3M9 14v3M12 7v3M17 7v3M15 14v3" /></g>
  </svg>
);
export const SvgAnnouncement04: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgAnnouncement04" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20.643 10.438H22m-1.81 2.714.905.453m-.905-5.881.905-.452m-11.13-.909H6.842c-1.52 0-2.28 0-2.861.296-.51.26-.926.676-1.186 1.186-.296.581-.296 1.341-.296 2.861v1.086c0 .843 0 1.265.138 1.597.183.444.536.796.98.98.332.137.753.137 1.596.137v3.846c0 .21 0 .315.009.403a1.81 1.81 0 0 0 1.623 1.624c.089.008.194.008.404.008s.315 0 .404-.008a1.81 1.81 0 0 0 1.623-1.624c.009-.088.009-.193.009-.403v-3.846h.678c1.599 0 3.554.857 5.062 1.68.88.479 1.32.719 1.608.683a.86.86 0 0 0 .626-.371c.169-.236.169-.709.169-1.654V6.025c0-.945 0-1.417-.17-1.653A.86.86 0 0 0 16.635 4c-.288-.035-.728.205-1.608.684-1.508.823-3.463 1.68-5.062 1.68" />
  </svg>
);
export const SvgArchive: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgArchive" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 7.997a2.3 2.3 0 0 1-.39-.035A2 2 0 0 1 2.038 6.39C2 6.197 2 5.965 2 5.5s0-.697.038-.89A2 2 0 0 1 3.61 3.038C3.803 3 4.035 3 4.5 3h15c.465 0 .697 0 .89.038a2 2 0 0 1 1.572 1.572c.038.193.038.425.038.89s0 .697-.038.89a2 2 0 0 1-1.572 1.572c-.107.02-.226.03-.39.035M10 13h4M4 8h16v8.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C17.72 21 16.88 21 15.2 21H8.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C4 18.72 4 17.88 4 16.2z" strokeWidth={1.5} />
  </svg>
);
export const SvgAward03: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgAward03" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7.869 15.46 7 22l4.588-2.753c.15-.09.225-.135.305-.152a.5.5 0 0 1 .214 0c.08.017.155.062.305.152L17 22l-.868-6.543m.294-11.208c.154.373.45.67.824.825l1.309.542a1.525 1.525 0 0 1 .825 1.992l-.542 1.308a1.52 1.52 0 0 0 0 1.168l.542 1.307a1.525 1.525 0 0 1-.826 1.993l-1.308.542c-.373.154-.67.45-.825.824l-.542 1.309a1.524 1.524 0 0 1-1.992.825l-1.308-.542a1.53 1.53 0 0 0-1.166 0l-1.31.542a1.524 1.524 0 0 1-1.99-.824l-.542-1.31a1.52 1.52 0 0 0-.824-.825l-1.31-.542a1.524 1.524 0 0 1-.825-1.991l.542-1.308a1.53 1.53 0 0 0 0-1.167l-.542-1.31a1.525 1.525 0 0 1 .826-1.992l1.307-.542c.374-.154.67-.45.825-.823l.543-1.309a1.524 1.524 0 0 1 1.991-.825l1.308.542c.374.154.794.154 1.167-.001l1.31-.54a1.525 1.525 0 0 1 1.99.825l.543 1.31z" />
  </svg>
);
export const SvgBagDollar01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBagDollar01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 6a4 4 0 0 0-8 0m6 5h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6v-1m0 7h-2m2 0v1m-8.408-7.648-.6 6.4c-.17 1.82-.256 2.73.046 3.432a3 3 0 0 0 1.32 1.45C5.03 22 5.944 22 7.771 22h8.458c1.828 0 2.742 0 3.413-.366a3 3 0 0 0 1.32-1.45c.302-.702.217-1.612.046-3.432l-.6-6.4c-.144-1.537-.216-2.305-.561-2.886a3 3 0 0 0-1.292-1.176C17.945 6 17.173 6 15.629 6H8.371c-1.543 0-2.315 0-2.925.29a3 3 0 0 0-1.292 1.176c-.346.581-.418 1.35-.562 2.886" />
  </svg>
);
export const SvgBank: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBank" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 9v8m4.5-8v8m5-8v8M19 9v8M3 18.6v.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 21 4.04 21 4.6 21h14.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 20.24 21 19.96 21 19.4v-.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C20.24 17 19.96 17 19.4 17H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 17.76 3 18.04 3 18.6m8.653-15.523-7.4 1.645c-.447.099-.67.149-.838.269a1 1 0 0 0-.334.417C3 5.597 3 5.826 3 6.283V7.4c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 9 4.04 9 4.6 9h14.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 8.24 21 7.96 21 7.4V6.283c0-.457 0-.686-.081-.875a1 1 0 0 0-.334-.417c-.167-.12-.39-.17-.838-.27l-7.4-1.644a2 2 0 0 0-.26-.049 1 1 0 0 0-.174 0c-.066.006-.13.02-.26.05" strokeWidth={1.5} />
  </svg>
);
export const SvgBankCheck: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBankCheck" {...props}>
    <rect width={22.263} height={13.979} x={1.219} y={5.011} stroke="currentColor" rx={1.294} strokeWidth={1.5} /><path stroke="currentColor" strokeLinecap="round" d="M4.584 8.376h6.213M4.584 10.447h4.142M12.868 15.624h3.107l1.346-1.795a.26.26 0 0 1 .414 0l1.346 1.795h2.071" strokeWidth={1.5} />
  </svg>
);
export const SvgBankDollar: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBankDollar" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="M14.5 21H4.6c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C3 20.24 3 19.96 3 19.4v-.8c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C3.76 17 4.04 17 4.6 17h9.9V9M5 9v8m4.5-8v8M19 9v2.5m-7.347-8.423-7.4 1.645c-.447.099-.67.149-.838.269a1 1 0 0 0-.334.417C3 5.597 3 5.826 3 6.283V7.4c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 9 4.04 9 4.6 9h14.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 8.24 21 7.96 21 7.4V6.283c0-.457 0-.686-.081-.875a1 1 0 0 0-.334-.417c-.167-.12-.39-.17-.838-.27l-7.4-1.644a2 2 0 0 0-.26-.049 1 1 0 0 0-.174 0c-.066.006-.13.02-.26.05M21 15h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H19m0-6v-1m0 7h-2m2 0v1" /></g>
  </svg>
);
export const SvgBankNote03: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBankNote03" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M14 9h-2.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H10m2-7v1m0 6v1m6-4h.01M6 12h.01M2 8.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 19 4.08 19 5.2 19h13.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 17.48 22 16.92 22 15.8V8.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 5 19.92 5 18.8 5H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 6.52 2 7.08 2 8.2M18.5 12a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0m-12 0a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" strokeWidth={1.5} />
  </svg>
);
export const SvgBankNoteScissors01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBankNoteScissors01" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="M2 14.5V8.2c0-1.12 0-1.68.218-2.108a2 2 0 0 1 .874-.874C3.52 5 4.08 5 5.2 5h13.6c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874C22 6.52 22 7.08 22 8.2v7.6c0 1.12 0 1.68-.218 2.108a2 2 0 0 1-.874.874C20.48 19 19.92 19 18.8 19h-8.3M2.917 18.972l6.798-2.117m-2.684-2.754-2.289 6.743m-2.916-3.817a1.154 1.154 0 1 1 1.611 1.652 1.154 1.154 0 0 1-1.61-1.652m3.222 3.305a1.154 1.154 0 1 1 1.61 1.652 1.154 1.154 0 0 1-1.61-1.652" /><path d="M13.5 9.75h-1.875a1.125 1.125 0 0 0 0 2.25h.75a1.125 1.125 0 0 1 0 2.25H10.5M12 9v.75m0 4.5V15" /></g>
  </svg>
);
export const SvgBriefcase02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBriefcase02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8 21V7c0-.93 0-1.395.102-1.776a3 3 0 0 1 2.122-2.122C10.605 3 11.07 3 12 3s1.395 0 1.777.102a3 3 0 0 1 2.12 2.122C16 5.605 16 6.07 16 7v14M5.2 21h13.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 19.48 22 18.92 22 17.8v-7.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 7 19.92 7 18.8 7H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 8.52 2 9.08 2 10.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 21 4.08 21 5.2 21" strokeWidth={1.5} />
  </svg>
);
export const SvgBrush01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBrush01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M9 11.222 12.778 15m-4.803 5.975C6.608 22.342 4 22 2 22c1.025-2-.342-4.608 1.025-5.975a3.5 3.5 0 0 1 4.95 4.95m3.947-5.05 9.137-9.868a2.204 2.204 0 0 0-3.116-3.116l-9.868 9.137c-.51.472-.765.709-.913.96a2 2 0 0 0-.038 1.968c.139.257.385.503.876.994s.737.737.994.876a2 2 0 0 0 1.968-.038c.251-.149.487-.404.96-.913" strokeWidth={1.5} />
  </svg>
);
export const SvgBuilding07: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBuilding07" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M7.5 11H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 11.76 3 12.04 3 12.6V21m13.5-10h2.9c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C21 11.76 21 12.04 21 12.6V21m-4.5 0V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C14.98 3 14.42 3 13.3 3h-2.6c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C7.5 4.52 7.5 5.08 7.5 6.2V21M22 21H2m9-14h2m-2 4h2m-2 4h2" strokeWidth={1.5} />
  </svg>
);
export const SvgBuildingArrowDown01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBuildingArrowDown01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12.8 11.222h4.7c.717 0 1.243.31 1.526.85.174.332.174.768.174 1.64V19m-6.4 0V7.489c0-.871 0-1.307-.174-1.64a1.58 1.58 0 0 0-.7-.68C11.584 5 11.136 5 10.24 5H7.36c-.896 0-1.344 0-1.686.17-.301.149-.546.387-.7.68-.174.332-.174.768-.174 1.639V19M20 19H4M7.6 8.111H10m-2.4 3.111H10m-2.4 3.111H10M18 7l2 2m0 0 2-2m-2 2V3" />
  </svg>
);
export const SvgBuildingStar01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBuildingStar01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13 11h2.4M21 21v-6.8c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.282-.415M13 21V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C11.48 3 10.92 3 9.8 3H6.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C3 4.52 3 5.08 3 6.2V21m19 0H2M6.5 7h3m-3 4h3m-3 4h3m9-11-.674 1.753c-.11.286-.165.428-.25.548q-.115.16-.275.275c-.12.085-.262.14-.548.25L15 7.5l1.753.674c.286.11.428.165.548.25q.16.115.275.275c.085.12.14.262.25.548L18.5 11l.674-1.753c.11-.286.165-.428.25-.548q.115-.16.275-.275c.12-.085.262-.14.548-.25L22 7.5l-1.753-.674c-.286-.11-.428-.165-.548-.25a1.2 1.2 0 0 1-.275-.275c-.085-.12-.14-.262-.25-.548z" />
  </svg>
);
export const SvgBus: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBus" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8.5 19v2.2c0 .28 0 .42-.054.527a.5.5 0 0 1-.219.219C8.12 22 7.98 22 7.7 22H5.8c-.28 0-.42 0-.527-.054a.5.5 0 0 1-.219-.219C5 21.62 5 21.48 5 21.2V19m14 0v2.2c0 .28 0 .42-.054.527a.5.5 0 0 1-.219.219C18.62 22 18.48 22 18.2 22h-1.9c-.28 0-.42 0-.527-.054a.5.5 0 0 1-.218-.219c-.055-.107-.055-.247-.055-.527V19M3 12h18M3 5.5h18m-14.5 10H8m8 0h1.5M7.8 19h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 16.72 21 15.88 21 14.2V6.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 2 17.88 2 16.2 2H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 4.28 3 5.12 3 6.8v7.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 19 6.12 19 7.8 19" strokeWidth={1.5} />
  </svg>
);
export const SvgCalculator: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCalculator" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m17.5 6.5-11 11m2-7v-4m-2 2h4m3 7h4M7.8 21h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 18.72 21 17.88 21 16.2V7.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 3 17.88 3 16.2 3H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 5.28 3 6.12 3 7.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 21 6.12 21 7.8 21" />
  </svg>
);
export const SvgCalendar: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 23 24" data-name="SvgCalendar" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M20.125 10H2.875m12.458-8v4M7.667 2v4m-.192 16h8.05c1.61 0 2.415 0 3.03-.327a2.94 2.94 0 0 0 1.257-1.311c.313-.642.313-1.482.313-3.162V8.8c0-1.68 0-2.52-.313-3.162a2.94 2.94 0 0 0-1.257-1.311C17.94 4 17.135 4 15.525 4h-8.05c-1.61 0-2.415 0-3.03.327a2.94 2.94 0 0 0-1.257 1.311c-.313.642-.313 1.482-.313 3.162v8.4c0 1.68 0 2.52.313 3.162a2.94 2.94 0 0 0 1.257 1.311C5.06 22 5.865 22 7.475 22" strokeWidth={1.5} />
  </svg>
);
export const SvgCalendarDollar01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCalendarDollar01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 8h-.002m0 0H3.002m17.996 0q.003.366.002.8v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 22 17.88 22 16.2 22H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 19.72 3 18.88 3 17.2V8.8q0-.434.002-.8m17.996 0c-.008-1.165-.055-1.831-.325-2.362a3 3 0 0 0-1.311-1.311C18.72 4 17.88 4 16.2 4H16M3.002 8H3m.002 0c.008-1.165.055-1.831.325-2.362a3 3 0 0 1 1.311-1.311C5.28 4 6.12 4 7.8 4H8m0 0h8M8 4V2m0 2v1m8-1V2m0 2v1m-4 7.09h.944c.599 0 1.118.296 1.379.728M12 12.091h-.833c-.92 0-1.667.651-1.667 1.455 0 .803.746 1.454 1.667 1.454h1.666c.92 0 1.667.651 1.667 1.455 0 .803-.746 1.454-1.667 1.454H12m0-5.818V11m0 6.91h-.944c-.599 0-1.118-.296-1.379-.728m2.323.727V19" />
  </svg>
);
export const SvgCalendarHeart01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCalendarHeart01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 8H3m13-6v3M8 2v3m-.2 17h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 19.72 21 18.88 21 17.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 4 17.88 4 16.2 4H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 6.28 3 7.12 3 8.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 22 6.12 22 7.8 22m4.197-9.67c-.8-.908-2.133-1.153-3.135-.32-1.002.832-1.143 2.224-.356 3.208.571.715 2.153 2.122 2.977 2.839.179.155.268.233.373.264.09.027.192.027.283 0 .104-.03.194-.109.372-.264.824-.717 2.407-2.124 2.978-2.84a2.256 2.256 0 0 0-.356-3.208c-1.02-.823-2.336-.587-3.136.322" />
  </svg>
);
export const SvgCalendarKey01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCalendarKey01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 8H3m13-6v3M8 2v3m6.884 9.382h.006M7.8 22h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 19.72 21 18.88 21 17.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 4 17.88 4 16.2 4H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 6.28 3 7.12 3 8.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 22 6.12 22 7.8 22m4.926-4.563a3.132 3.132 0 1 0-1.347-3.895c-.087.212-.13.318-.174.375a.45.45 0 0 1-.143.126c-.062.038-.147.061-.317.107l-3.64.99c-.124.034-.185.05-.24.08a.5.5 0 0 0-.128.1c-.043.045-.075.1-.138.211l-.45.787c-.146.254-.218.381-.224.506a.52.52 0 0 0 .084.312c.069.104.196.177.45.322l1.087.622.518-.906.907.519.518-.906.906.519 1.125-.307c.17-.046.255-.069.327-.068.076 0 .118.009.188.037.067.026.158.096.34.235q.165.127.351.234" />
  </svg>
);
export const SvgCalendarShield01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCalendarShield01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 8H3m13-6v3M8 2v3m-.2 17h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 19.72 21 18.88 21 17.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 4 17.88 4 16.2 4H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 6.28 3 7.12 3 8.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 22 6.12 22 7.8 22m7.7-6.975c0 2.232-2.342 3.855-3.195 4.372-.096.058-.145.088-.213.103a.5.5 0 0 1-.184 0c-.068-.015-.116-.045-.213-.103-.853-.517-3.195-2.14-3.195-4.372V12.85c0-.363 0-.545.057-.701a.9.9 0 0 1 .24-.359c.12-.11.284-.174.611-.302l2.346-.914c.091-.036.137-.053.183-.06a.4.4 0 0 1 .126 0c.046.007.092.024.183.06l2.346.914c.327.128.49.191.611.302a.9.9 0 0 1 .24.359c.057.156.057.338.057.701z" />
  </svg>
);
export const SvgCamera01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCamera01" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="M2 8.377c0-.35 0-.525.015-.673a3 3 0 0 1 2.69-2.69C4.851 5 5.035 5 5.404 5c.143 0 .214 0 .274-.004a2 2 0 0 0 1.735-1.25c.023-.056.044-.12.086-.246s.063-.19.086-.246a2 2 0 0 1 1.735-1.25C9.38 2 9.448 2 9.58 2h4.838c.133 0 .2 0 .26.004a2 2 0 0 1 1.735 1.25c.023.056.044.12.086.246s.063.19.086.246a2 2 0 0 0 1.735 1.25c.06.004.131.004.273.004.37 0 .554 0 .702.015a3 3 0 0 1 2.69 2.69c.014.147.014.322.014.672V16.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C19.72 21 18.88 21 17.2 21H6.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C2 18.72 2 17.88 2 16.2z" /><path d="M12 16.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8" /></g>
  </svg>
);
export const SvgCameraLens: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCameraLens" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M21.416 15.341a9.17 9.17 0 0 1-9.539.659M2.584 8.659a9.17 9.17 0 0 1 9.56-.648m3.23 6.113A9.17 9.17 0 0 0 19.6 5.512M8.581 9.904A9.17 9.17 0 0 0 4.4 18.488m11.128-8.351a9.17 9.17 0 0 0-5.345-7.965M8.476 13.926a9.17 9.17 0 0 0 5.342 7.902m5.253-16.9c3.905 3.906 3.905 10.238 0 14.143s-10.237 3.905-14.142 0-3.905-10.237 0-14.142 10.237-3.905 14.142 0m-4.243 4.244a4 4 0 1 1-5.656 5.656 4 4 0 0 1 5.656-5.656" strokeWidth={1.5} />
  </svg>
);
export const SvgCar01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCar01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 13h3M2 9l2 1 1.27-3.812c.263-.787.394-1.18.637-1.471a2 2 0 0 1 .803-.578C7.062 4 7.477 4 8.306 4h7.388c.829 0 1.244 0 1.596.139a2 2 0 0 1 .803.578c.243.29.374.684.636 1.471L20 10l2-1m-6 4h3M6.8 10h10.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C22 12.28 22 13.12 22 14.8v2.7c0 .465 0 .697-.038.89a2 2 0 0 1-1.572 1.572c-.193.038-.425.038-.89.038H19a2 2 0 0 1-2-2 .5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5 2 2 0 0 1-2 2h-.5c-.465 0-.697 0-.89-.038a2 2 0 0 1-1.572-1.572C2 18.197 2 17.965 2 17.5v-2.7c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C4.28 10 5.12 10 6.8 10" strokeWidth={1.5} />
  </svg>
);
export const SvgCertificate01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCertificate01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6.5 20H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-1.5M12 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6m0 0h.021L8.83 22.193 6 19.364l3.02-3.02M12 19l3.193 3.193 2.828-2.829-3.02-3.02M9 6h6M7 9.5h10" strokeWidth={1.5} />
  </svg>
);
export const SvgClockDollar: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgClockDollar" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21.95 13q.05-.493.05-1c0-5.523-4.477-10-10-10S2 6.477 2 12s4.477 10 10 10a10 10 0 0 0 1-.05M12 6v6l3.738 1.87m3.762 1.72h.944c.599 0 1.118.296 1.379.728m-2.323-.727h-.833c-.92 0-1.667.651-1.667 1.455 0 .803.746 1.454 1.667 1.454h1.666c.92 0 1.667.651 1.667 1.455 0 .803-.746 1.454-1.667 1.454H19.5m0-5.818V14.5m0 6.91h-.944c-.599 0-1.118-.296-1.379-.728m2.323.727V22.5" />
  </svg>
);
export const SvgCloud01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCloud01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6.5 19a4.5 4.5 0 0 1-.42-8.98 6.002 6.002 0 0 1 11.84 0A4.5 4.5 0 0 1 17.5 19z" strokeWidth={1.5} />
  </svg>
);
export const SvgCodeSnippet02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCodeSnippet02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m17 17 5-5-5-5M7 7l-5 5 5 5m7-14-4 18" strokeWidth={1.5} />
  </svg>
);
export const SvgCoinsHand: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCoinsHand" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M13.53 8.352a3.5 3.5 0 1 1 .941-4.704M6 20.088h2.61q.512 0 1.009.12l2.758.67c.598.147 1.222.16 1.826.043l3.05-.593a4.2 4.2 0 0 0 2.127-1.107l2.158-2.1a1.503 1.503 0 0 0 0-2.168 1.61 1.61 0 0 0-2.06-.143l-2.515 1.835c-.36.263-.799.405-1.25.405h-2.428 1.546c.871 0 1.577-.687 1.577-1.534v-.307c0-.703-.492-1.317-1.194-1.487l-2.385-.58A5 5 0 0 0 11.643 13c-.965 0-2.711.799-2.711.799L6 15.025M20 6.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M2 14.6v5.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C2.76 22 3.04 22 3.6 22h.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C6 21.24 6 20.96 6 20.4v-5.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C5.24 13 4.96 13 4.4 13h-.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C2 13.76 2 14.04 2 14.6" strokeWidth={1.5} />
  </svg>
);
export const SvgCoinsHand02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCoinsHand02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13.53 15.648a3.5 3.5 0 1 0 .941 4.704M6 3.912h2.61q.512 0 1.009-.12l2.758-.67a4.3 4.3 0 0 1 1.826-.043l3.05.593a4.2 4.2 0 0 1 2.127 1.107l2.158 2.1c.616.598.616 1.569 0 2.168a1.61 1.61 0 0 1-2.06.143l-2.515-1.835a2.1 2.1 0 0 0-1.25-.405h-2.428 1.546c.871 0 1.577.687 1.577 1.534v.307c0 .703-.492 1.317-1.194 1.487l-2.385.58a5 5 0 0 1-1.186.142c-.965 0-2.711-.799-2.711-.799L6 8.975M20 17.5a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0M2 9.4V3.6c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C2.76 2 3.04 2 3.6 2h.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C6 2.76 6 3.04 6 3.6v5.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437C5.24 11 4.96 11 4.4 11h-.8c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C2 10.24 2 9.96 2 9.4" />
  </svg>
);
export const SvgCoinsHeart01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCoinsHeart01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14 6.25c0 1.243-2.686 2.25-6 2.25S2 7.493 2 6.25m12 0C14 5.007 11.314 4 8 4S2 5.007 2 6.25m12 0V8.5M2 6.25v10.5C2 17.993 4.686 19 8 19c.701 0 1.374-.045 2-.128M2 9.75C2 10.993 4.686 12 8 12c.701 0 1.374-.045 2-.128m-8 1.376c0 1.242 2.686 2.25 6 2.25.701 0 1.374-.046 2-.128m7.497-2.42c-.9-1.04-2.4-1.319-3.527-.368s-1.286 2.542-.401 3.667S17.497 20 17.497 20s3.043-2.626 3.928-3.75a2.606 2.606 0 0 0-.4-3.668c-1.147-.941-2.628-.672-3.528.367" />
  </svg>
);
export const SvgCoinsPlus01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCoinsPlus01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 5c0 1.105-2.462 2-5.5 2S4 6.105 4 5m11 0c0-1.105-2.462-2-5.5-2S4 3.895 4 5m11 0v9c-1.5.5-4.17 1-5.5 1-3.038 0-5.5-.895-5.5-2m0-8v12c0 1.105 2.462 2 5.5 2 1.33 0 2.55-.172 3.5-.457M4 9c0 1.105 2.462 2 5.5 2 1.33 0 4.5-.5 5.5-1m3 10v-3m0 0v-3m0 3h-3m3 0h3" />
  </svg>
);
export const SvgCoinsStacked03: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCoinsStacked03" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M13 5c0 1.105-2.462 2-5.5 2S2 6.105 2 5m11 0c0-1.105-2.462-2-5.5-2S2 3.895 2 5m11 0v1.5M2 5v12c0 1.105 2.462 2 5.5 2m0-8q-.253 0-.5-.008C4.197 10.9 2 10.043 2 9m5.5 6C4.462 15 2 14.105 2 13m20-1.5c0 1.105-2.462 2-5.5 2s-5.5-.895-5.5-2m11 0c0-1.105-2.462-2-5.5-2s-5.5.895-5.5 2m11 0V19c0 1.105-2.462 2-5.5 2s-5.5-.895-5.5-2v-7.5m11 3.75c0 1.105-2.462 2-5.5 2s-5.5-.895-5.5-2" strokeWidth={1.5} />
  </svg>
);
export const SvgCouch: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCouch" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3.5 10H5v4h14v-4h1.5m-17 0H2v6a2 2 0 0 0 2 2h2m-2.5-8V7a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v3m0 0H22v6a2 2 0 0 1-2 2h-2m0 0 1 4m-1-4H6m0 0-1 4" />
  </svg>
);
export const SvgCouchArrowDown: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCouchArrowDown" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4.125 10.824H5.25v3.058h10.5v-3.059h1.125m-12.75 0H3v4.118a2 2 0 0 0 2 2h1m-1.875-6.118V9a2 2 0 0 1 2-2h8.75a2 2 0 0 1 2 2v1.824m0 0H18v4.117a2 2 0 0 1-2 2h-1m0 0L15.75 20M15 16.941H6m0 0L5.25 20M18 6l2 2m0 0 2-2m-2 2V2" />
  </svg>
);
export const SvgCreditCard02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCreditCard02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M22 10H2m9 4H6M2 8.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 19 4.08 19 5.2 19h13.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 17.48 22 16.92 22 15.8V8.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 5 19.92 5 18.8 5H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 6.52 2 7.08 2 8.2" strokeWidth={1.5} />
  </svg>
);
export const SvgCreditCardCheck: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCreditCardCheck" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m16 18 2 2 4-4m0-6H2m20 2V8.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 5 19.92 5 18.8 5H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 6.52 2 7.08 2 8.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 19 4.08 19 5.2 19H12" strokeWidth={1.5} />
  </svg>
);
export const SvgCreditCardScissors: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCreditCardScissors" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M22 9H2m3.5 9h-.3c-1.12 0-1.68 0-2.108-.218a2 2 0 0 1-.874-.874C2 16.48 2 15.92 2 14.8V7.2c0-1.12 0-1.68.218-2.108a2 2 0 0 1 .874-.874C3.52 4 4.08 4 5.2 4h13.6c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874C22 5.52 22 6.08 22 7.2v7.6c0 1.12 0 1.68-.218 2.108a2 2 0 0 1-.874.874C20.48 18 19.92 18 18.8 18h-.3m-9.75-2.2L17 20m0-5-8.25 4.2M9.5 13a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3m0 6a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3" />
  </svg>
);
export const SvgCurrencyDollar: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgCurrencyDollar" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M6 16a4 4 0 0 0 4 4h4a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h4a4 4 0 0 1 4 4m-6-6v20" strokeWidth={1.5} />
  </svg>
);
export const SvgDataflow04: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgDataflow04" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 18v-.2c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 13 7.12 13 8.8 13h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 15.28 20 16.12 20 17.8v.2M4 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4m16 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4m-8 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4m0 0V8M6 8h12c.932 0 1.398 0 1.765-.152a2 2 0 0 0 1.083-1.083C21 6.398 21 5.932 21 5s0-1.398-.152-1.765a2 2 0 0 0-1.083-1.083C19.398 2 18.932 2 18 2H6c-.932 0-1.398 0-1.765.152a2 2 0 0 0-1.083 1.083C3 3.602 3 4.068 3 5s0 1.398.152 1.765a2 2 0 0 0 1.083 1.083C4.602 8 5.068 8 6 8" />
  </svg>
);
export const SvgDiamond01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgDiamond01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M2.5 9h19M10 3 8 9l4 11.5L16 9l-2-6m-1.386 17.263 8.959-10.75c.152-.183.228-.274.257-.376a.5.5 0 0 0 0-.274c-.03-.102-.105-.193-.257-.375l-4.334-5.2c-.088-.106-.132-.159-.186-.197a.5.5 0 0 0-.158-.074C16.831 3 16.763 3 16.625 3h-9.25c-.138 0-.207 0-.271.017a.5.5 0 0 0-.158.074 1 1 0 0 0-.186.197l-4.334 5.2c-.152.182-.227.273-.256.375a.5.5 0 0 0 0 .274c.029.102.105.193.256.375l8.959 10.75c.211.254.317.38.443.427a.5.5 0 0 0 .343 0c.126-.047.232-.173.443-.426" strokeWidth={1.5} />
  </svg>
);
export const SvgDollarHand: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgDollarHand" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 20.087h2.61q.512 0 1.009.122l2.758.67c.598.146 1.222.16 1.826.042l3.05-.593a4.2 4.2 0 0 0 2.127-1.107l2.158-2.1a1.503 1.503 0 0 0 0-2.168 1.61 1.61 0 0 0-2.06-.143l-2.515 1.835c-.36.263-.799.405-1.25.405h-2.428 1.546c.871 0 1.577-.687 1.577-1.534v-.307c0-.703-.492-1.317-1.194-1.487l-2.385-.58A5 5 0 0 0 11.643 13c-.965 0-2.711.799-2.711.799L6 15.025M21 3.25h-2.5m0 0h-.625a1.875 1.875 0 0 0 0 3.75h1.25a1.875 1.875 0 0 1 0 3.75H18.5m0-7.5V2m0 8.75H16m2.5 0V12M2 14.6v5.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C2.76 22 3.04 22 3.6 22h.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C6 21.24 6 20.96 6 20.4v-5.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C5.24 13 4.96 13 4.4 13h-.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C2 13.76 2 14.04 2 14.6" />
  </svg>
);
export const SvgDollarTransaction: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgDollarTransaction" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="m14 22-2-2-2.75 2-2.5-2L4 22V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8v4.7m1 3.5h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H19m0-6v-1m0 7h-2m2 0v1M8 8h8m-8 4h5m-5 4h2" />
  </svg>
);
export const SvgEnvelopeDollar01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgEnvelopeDollar01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21.184 7.471 16.5 4.5l4.468 2.83q.122.078.216.141m0 0 .088.056c.266.173.399.26.495.374a1 1 0 0 1 .189.348c.044.143.044.302.044.62V16.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C19.72 21 18.88 21 17.2 21H6.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C2 18.72 2 17.88 2 16.2V8.868c0-.317 0-.476.044-.62a1 1 0 0 1 .189-.347c.096-.115.229-.201.495-.374l.088-.056m18.368 0c.203.136.314.227.36.335a.5.5 0 0 1 0 .388c-.06.141-.232.253-.576.477l-7.224 4.695c-.631.41-.947.616-1.287.696-.3.07-.613.07-.914 0-.34-.08-.656-.285-1.287-.696L3.032 8.671c-.344-.224-.516-.336-.576-.477a.5.5 0 0 1 0-.388c.046-.108.157-.199.36-.335m0 0L7.5 4.5 3.032 7.33q-.122.078-.216.141M14 3h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6V2m0 7h-2m2 0v1" />
  </svg>
);
export const SvgGift02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgGift02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7m0 0h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7m0 0v15M2 14h20M2 10.2v8.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 22 4.08 22 5.2 22h13.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 20.48 22 19.92 22 18.8v-8.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 7 19.92 7 18.8 7H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 8.52 2 9.08 2 10.2" />
  </svg>
);
export const SvgGlasses02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgGlasses02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M10 14.535a4.01 4.01 0 0 1 4 0M2 15l.701-7.015c.027-.266.04-.399.06-.513A3 3 0 0 1 5.485 5.01C5.599 5 5.733 5 6 5m16 10-.701-7.015c-.027-.266-.04-.399-.06-.513a3 3 0 0 0-2.723-2.463C18.402 5 18.268 5 18 5m-9.172 7.172a4 4 0 1 1-5.656 5.656 4 4 0 0 1 5.656-5.656m12 0a4 4 0 1 1-5.656 5.656 4 4 0 0 1 5.656-5.656" strokeWidth={1.5} />
  </svg>
);
export const SvgGlassFork01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgGlassFork01" {...props}>
    <g><path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 21h3.5m0 0H11m-3.5 0v-6m0 0c3.78.049 4.475-2.752 4.5-9.502a.996.996 0 0 0-.995-.998H4.02a1 1 0 0 0-.998 1.022c.144 6.254.504 9.589 4.478 9.478M18 21v-9m0 0c2.865-.005 3-1 3-7.5M18 12c-3.156.035-2.941-1.989-3-7.5m3 7.5V4.5" /></g>
  </svg>
);
export const SvgGlobe02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgGlobe02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10m0-20a15.3 15.3 0 0 0-4 10 15.3 15.3 0 0 0 4 10m0-20C6.477 2 2 6.477 2 12s4.477 10 10 10m0-20c5.523 0 10 4.477 10 10s-4.477 10-10 10M2.5 9h19m-19 6h19" strokeWidth={1.5} />
  </svg>
);
export const SvgGlobeArrowDown01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgGlobeArrowDown01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 6a12.24 12.24 0 0 1 3.2 8 12.24 12.24 0 0 1-3.2 8m0-16a12.24 12.24 0 0 0-3.2 8 12.24 12.24 0 0 0 3.2 8m0-16a8 8 0 1 0 0 16m0-16a8 8 0 1 1 0 16M3.4 11.6h15.2M3.4 16.4h15.2M18 5l2 2m0 0 2-2m-2 2V1" />
  </svg>
);
export const SvgHandShakeDollar01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgHandShakeDollar01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M18.396 14.15v-.984a.33.33 0 0 1 .33-.33h2.972a.33.33 0 0 1 .33.33v6.9a.33.33 0 0 1-.33.33h-2.972a.33.33 0 0 1-.33-.33v-.494m0-5.422c-2.625-1.082-3.468-2.724-5.549-1.798-.763.34-1.106.744-1.681 1.322m7.23.476v5.422m-3.104.494c.336-1.876.14-3.165-2.053-4.933-.321.06-1.797 1.026-1.797 1.026s-1.925.424-1.725-.92a45 45 0 0 1 1.449-1.565m4.126 6.392c1.235-.058 1.915-.151 3.104-.494m-3.104.494c-.032 1.3-3.577 1.36-3.577 1.36s-2.069.166-5.086-1.36l-.931-.144m5.468-6.248s-3.35.272-5.468.67m0 0v-1.178a.33.33 0 0 0-.33-.33H2.396a.33.33 0 0 0-.33.33v6.9c0 .182.148.33.33.33h2.972a.33.33 0 0 0 .33-.33v-.144m0-5.578v5.578M13.715 3h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 1 1 0 3h-.5m0-6V2m0 7h-2m2 0v1" />
  </svg>
);
export const SvgHeart: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgHeart" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M11.993 5.136c-2-2.338-5.333-2.966-7.838-.826s-2.858 5.719-.89 8.25c1.635 2.105 6.585 6.544 8.207 7.98.182.162.272.242.378.274a.5.5 0 0 0 .286 0c.106-.032.197-.112.378-.273 1.623-1.437 6.573-5.876 8.208-7.98 1.967-2.532 1.658-6.133-.89-8.251s-5.84-1.512-7.839.826" clipRule="evenodd" strokeWidth={1.5} />
  </svg>
);
export const SvgHeartHand: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgHeartHand" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 20.087h2.61q.512 0 1.009.122l2.758.67c.598.146 1.222.16 1.826.042l3.05-.593a4.2 4.2 0 0 0 2.127-1.108l2.158-2.098a1.503 1.503 0 0 0 0-2.169 1.61 1.61 0 0 0-2.06-.143l-2.515 1.835c-.36.263-.799.405-1.25.405h-2.428 1.546c.871 0 1.577-.687 1.577-1.534v-.307c0-.704-.492-1.317-1.194-1.487l-2.385-.58A5 5 0 0 0 11.643 13c-.965 0-2.711.799-2.711.799L6 15.025M2 14.6v5.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C2.76 22 3.04 22 3.6 22h.8c.56 0 .84 0 1.054-.11a1 1 0 0 0 .437-.436C6 21.24 6 20.96 6 20.4v-5.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437c-.214-.11-.494-.11-1.054-.11h-.8c-.56 0-.84 0-1.054.11a1 1 0 0 0-.437.437C2 13.76 2 14.04 2 14.6M17.191 3.592c-.596-1.249-1.972-1.91-3.31-1.272-1.339.639-1.909 2.153-1.349 3.483.347.821 1.339 2.417 2.046 3.516.261.406.392.609.583.728.164.102.369.157.561.15.225-.007.44-.118.87-.339 1.161-.598 2.818-1.484 3.529-2.022a2.66 2.66 0 0 0 .574-3.69c-.861-1.217-2.362-1.337-3.504-.554" />
  </svg>
);
export const SvgHeartHand02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgHeartHand02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 3.986h2.61q.512 0 1.009-.121l2.758-.67a4.3 4.3 0 0 1 1.826-.043l3.05.593a4.2 4.2 0 0 1 2.127 1.108l2.158 2.099c.616.598.616 1.569 0 2.168a1.61 1.61 0 0 1-2.06.143l-2.515-1.835a2.1 2.1 0 0 0-1.25-.405h-2.428 1.546c.871 0 1.577.687 1.577 1.534v.307c0 .704-.492 1.317-1.194 1.487l-2.385.58a5 5 0 0 1-1.186.142c-.965 0-2.711-.799-2.711-.799L6 9.048m-4 .425v-5.8c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437c.214-.109.494-.109 1.054-.109h.8c.56 0 .84 0 1.054.11a1 1 0 0 1 .437.436C6 2.833 6 3.113 6 3.673v5.8c0 .56 0 .84-.109 1.054a1 1 0 0 1-.437.437c-.214.11-.494.11-1.054.11h-.8c-.56 0-.84 0-1.054-.11a1 1 0 0 1-.437-.437C2 10.313 2 10.033 2 9.473m14.419 5.97c1.062-.887 2.588-.917 3.54.22s.84 2.751-.221 3.728c-.657.603-2.222 1.642-3.322 2.348-.407.26-.61.39-.833.42-.191.024-.4-.011-.573-.097-.202-.1-.35-.29-.65-.67-.808-1.026-1.947-2.52-2.37-3.306a2.66 2.66 0 0 1 1.012-3.594c1.29-.75 2.704-.235 3.417.952" />
  </svg>
);
export const SvgHome03: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgHome03" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 21v-7.4c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C9.76 12 10.04 12 10.6 12h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C15 12.76 15 13.04 15 13.6V21M2 9.5l9.04-6.78c.344-.258.516-.387.705-.437a1 1 0 0 1 .51 0c.189.05.36.179.705.437L22 9.5M4 8v9.8c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C5.52 21 6.08 21 7.2 21h9.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C20 19.48 20 18.92 20 17.8V8l-6.08-4.56c-.688-.516-1.033-.775-1.41-.874a2 2 0 0 0-1.02 0c-.377.1-.722.358-1.41.874z" />
  </svg>
);
export const SvgHomeZap: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgHomeZap" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="m2 9.5 9.04-6.78c.344-.258.516-.387.705-.437a1 1 0 0 1 .51 0c.189.05.36.179.705.437L22 9.5M4 8v9.8c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C5.52 21 6.08 21 7.2 21h9.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C20 19.48 20 18.92 20 17.8V8l-6.08-4.56c-.688-.516-1.033-.775-1.41-.874a2 2 0 0 0-1.02 0c-.377.1-.722.358-1.41.874z" /><path d="M12.667 9 10 13h4l-2.667 4" /></g>
  </svg>
);
export const SvgHourglass01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgHourglass01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 12 7.727 8.44c-.635-.53-.952-.794-1.18-1.119a3 3 0 0 1-.444-.947C6 5.991 6 5.578 6 4.752V2m6 10 4.273-3.56c.635-.53.952-.794 1.18-1.119a3 3 0 0 0 .444-.947C18 5.991 18 5.578 18 4.752V2m-6 10-4.273 3.56c-.635.53-.952.794-1.18 1.119a3 3 0 0 0-.444.947C6 18.009 6 18.422 6 19.248V22m6-10 4.273 3.56c.635.53.952.794 1.18 1.119a3 3 0 0 1 .444.947c.103.383.103.796.103 1.622V22M4 2h16M4 22h16" strokeWidth={1.5} />
  </svg>
);
export const SvgIou: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgIou" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5 9.5v5m10-5V13c0 1 1.268 1.496 2 1.5.75 0 2-.5 2-1.5V9.5M2 8.2v7.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 19 4.08 19 5.2 19h13.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 17.48 22 16.92 22 15.8V8.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 5 19.92 5 18.8 5H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 6.52 2 7.08 2 8.2M12.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0" />
  </svg>
);
export const SvgKeyHand: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgKeyHand" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 20.087h2.61q.512 0 1.009.122l2.758.67c.598.146 1.222.16 1.826.042l3.05-.593a4.2 4.2 0 0 0 2.127-1.108l2.158-2.098a1.503 1.503 0 0 0 0-2.169 1.61 1.61 0 0 0-2.06-.143l-2.515 1.835c-.36.263-.799.405-1.25.405h-2.428 1.546c.871 0 1.577-.687 1.577-1.534v-.307c0-.704-.492-1.317-1.194-1.487l-2.385-.58A5 5 0 0 0 11.643 13c-.965 0-2.711.799-2.711.799L6 15.025m11.958-9.24.005.003M2 14.6v5.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C2.76 22 3.04 22 3.6 22h.8c.56 0 .84 0 1.054-.11a1 1 0 0 0 .437-.436C6 21.24 6 20.96 6 20.4v-5.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437c-.214-.11-.494-.11-1.054-.11h-.8c-.56 0-.84 0-1.054.11a1 1 0 0 0-.437.437C2 13.76 2 14.04 2 14.6m14.632-5.82c1.742.77 3.747.055 4.48-1.599s-.088-3.618-1.83-4.39c-1.741-.77-3.746-.055-4.478 1.599q-.09.204-.15.415c-.065.23-.098.345-.139.41a.45.45 0 0 1-.138.145c-.062.044-.15.076-.329.14l-3.815 1.36a1.2 1.2 0 0 0-.248.106.5.5 0 0 0-.127.116c-.04.051-.067.112-.121.234l-.384.867c-.123.28-.185.42-.175.551a.56.56 0 0 0 .133.32c.088.104.236.17.53.3l.913.404c.129.057.193.085.26.098q.089.018.178.008c.067-.008.131-.03.26-.077l3.815-1.36c.178-.064.267-.096.346-.102a.5.5 0 0 1 .208.022c.076.023.184.088.4.218q.196.118.411.214" />
  </svg>
);
export const SvgLaptop03: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgLaptop03" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 16V7.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C18.48 4 17.92 4 16.8 4H7.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C4 5.52 4 6.08 4 7.2V16m.667 4h14.666c.62 0 .93 0 1.185-.068a2 2 0 0 0 1.414-1.414c.068-.255.068-.565.068-1.185 0-.31 0-.465-.034-.592a1 1 0 0 0-.707-.707C21.132 16 20.977 16 20.667 16H3.333c-.31 0-.465 0-.592.034a1 1 0 0 0-.707.707C2 16.868 2 17.023 2 17.333c0 .62 0 .93.068 1.185a2 2 0 0 0 1.414 1.414c.255.068.565.068 1.185.068" />
  </svg>
);
export const SvgLaptopArrowDown01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgLaptopArrowDown01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16.5 17v-6.6c0-.84 0-1.26-.163-1.581a1.5 1.5 0 0 0-.656-.656C15.361 8 14.941 8 14.1 8H6.9c-.84 0-1.26 0-1.581.163a1.5 1.5 0 0 0-.656.656c-.163.32-.163.74-.163 1.581V17M18 7l2 2m0 0 2-2m-2 2V3M5 20h11c.465 0 .698 0 .888-.051a1.5 1.5 0 0 0 1.06-1.06C18 18.696 18 18.464 18 18c0-.233 0-.349-.026-.444a.75.75 0 0 0-.53-.53C17.35 17 17.233 17 17 17H4c-.232 0-.349 0-.444.026a.75.75 0 0 0-.53.53C3 17.65 3 17.767 3 18c0 .465 0 .697.051.888a1.5 1.5 0 0 0 1.06 1.06C4.304 20 4.536 20 5 20" />
  </svg>
);
export const SvgLaptopCloud01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgLaptopCloud01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeMiterlimit={1.414} strokeWidth={1.5} d="M20 16V7.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C18.48 4 17.92 4 16.8 4H7.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C4 5.52 4 6.08 4 7.2V16m.667 4h14.666c.62 0 .93 0 1.185-.068a2 2 0 0 0 1.414-1.414c.068-.255.068-.565.068-1.185 0-.31 0-.465-.034-.592a1 1 0 0 0-.707-.707C21.132 16 20.977 16 20.667 16H3.333c-.31 0-.465 0-.592.034a1 1 0 0 0-.707.707C2 16.868 2 17.023 2 17.333c0 .62 0 .93.068 1.185a2 2 0 0 0 1.414 1.414c.255.068.565.068 1.185.068M9.8 12.929c-.994 0-1.8-.864-1.8-1.929 0-1.004.717-1.83 1.632-1.92.187-1.22 1.176-2.151 2.368-2.151s2.18.93 2.368 2.15C15.283 9.172 16 9.997 16 11c0 1.065-.806 1.929-1.8 1.929z" />
  </svg>
);
export const SvgLightbulb05: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgLightbulb05" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12 2v1m-9 9H2m3.5-6.5-.6-.6m13.6.6.6-.6M22 12h-1m-11 1.5h4m-2 0v5m3.5-1.626a6 6 0 1 0-7 0V18.8c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C10.02 22 10.58 22 11.7 22h.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874c.218-.428.218-.988.218-2.108z" strokeWidth={1.5} />
  </svg>
);
export const SvgLightbulbArrowDown01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgLightbulbArrowDown01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 4v.8M3.8 12H3m2.8-5.2-.48-.48M19 12h-.8m-8.8 1.2h3.2m-1.6 0v4M18 7l2 2m0 0 2-2m-2 2V3m-6.2 12.9a4.8 4.8 0 1 0-5.6 0v1.54c0 .896 0 1.344.174 1.686a1.6 1.6 0 0 0 .7.7c.342.174.79.174 1.686.174h.48c.896 0 1.344 0 1.686-.174a1.6 1.6 0 0 0 .7-.7c.174-.342.174-.79.174-1.686z" />
  </svg>
);
export const SvgLockDollar01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgLockDollar01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 9V7c0-2.761-2.239-4-5-4S7 4.239 7 7v2m5 3.09h.944c.599 0 1.118.296 1.378.728M12 12.091h-.833c-.92 0-1.667.651-1.667 1.455 0 .803.746 1.454 1.667 1.454h1.666c.92 0 1.667.651 1.667 1.454 0 .804-.746 1.455-1.667 1.455H12m0-5.818V11m0 6.91h-.944c-.599 0-1.118-.296-1.379-.728m2.323.727V19m-3.2 2h6.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C20 18.72 20 17.88 20 16.2v-1.4c0-1.68 0-3.52-.327-4.162a3 3 0 0 0-1.311-1.311C17.72 9 16.88 9 15.2 9H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 11.28 4 13.12 4 14.8v1.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 21 7.12 21 8.8 21" />
  </svg>
);
export const SvgMicroscope: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMicroscope" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 22h9M11 6.252a8 8 0 0 1 5 15.166M5.5 13h4c.465 0 .697 0 .89.038a2 2 0 0 1 1.572 1.572c.038.193.038.425.038.89s0 .697-.038.89a2 2 0 0 1-1.572 1.572C10.197 18 9.965 18 9.5 18h-4c-.465 0-.697 0-.89-.038a2 2 0 0 1-1.572-1.572C3 16.197 3 15.965 3 15.5s0-.697.038-.89a2 2 0 0 1 1.572-1.572C4.803 13 5.035 13 5.5 13M4 5.5V13h7V5.5a3.5 3.5 0 1 0-7 0" />
  </svg>
);
export const SvgMicroscopeArrowDown01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMicroscopeArrowDown01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 21h7.5M9.667 7.614a6.6 6.6 0 0 1 1.666-.214C15.015 7.4 18 10.444 18 14.2c0 2.854-1.723 5.297-4.167 6.306M18 7l2 2m0 0 2-2m-2 2V3M5.083 13.35h3.334c.387 0 .58 0 .741.033a1.68 1.68 0 0 1 1.31 1.335c.032.165.032.362.032.757s0 .592-.032.757a1.68 1.68 0 0 1-1.31 1.335c-.16.033-.354.033-.741.033H5.083c-.387 0-.58 0-.741-.033a1.68 1.68 0 0 1-1.31-1.335C3 16.067 3 15.87 3 15.475s0-.592.032-.757a1.68 1.68 0 0 1 1.31-1.335c.16-.033.354-.033.741-.033m-1.25-6.375v6.375h5.834V6.975C9.667 5.332 8.36 4 6.75 4S3.833 5.332 3.833 6.975" />
  </svg>
);
export const SvgMoneyBag: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMoneyBag" {...props}>
    <g stroke="currentColor" strokeWidth={1.5}><path strokeLinejoin="round" d="M20.5 16.648v2.51a2 2 0 0 1-1.168 1.82l-.232.106a17 17 0 0 1-13.9.105l-.472-.207a2 2 0 0 1-1.195-1.88l.062-2.587A12 12 0 0 1 9.527 6.452l5.701-3.34c.88-.514.515-1.862-.505-1.862H9.736c-1.015 0-1.384 1.339-.512 1.859l5.42 3.231A12 12 0 0 1 20.5 16.648z" /><g strokeLinecap="round"><path strokeLinejoin="round" d="M14.2 11.25h-3.136a1.364 1.364 0 1 0 0 2.727h2a1.636 1.636 0 1 1 0 3.273H9.7" /><path d="M12.2 9.25v2M12.2 17.25v2" /></g></g>
  </svg>
);
export const SvgMoneyBagAlert: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMoneyBagAlert" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 10.5v5m0 2.674h.005m8.495-1.526v2.51a2 2 0 0 1-1.168 1.82l-.232.106a17 17 0 0 1-13.9.105l-.472-.207a2 2 0 0 1-1.195-1.88l.062-2.587A12 12 0 0 1 9.527 6.452l5.701-3.34c.88-.514.515-1.862-.505-1.862H9.736c-1.015 0-1.384 1.339-.512 1.859l5.42 3.231A12 12 0 0 1 20.5 16.648" />
  </svg>
);
export const SvgMusicNote01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMusicNote01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 18V6.355c0-.481 0-.722.088-.917a1 1 0 0 1 .358-.424c.178-.118.416-.158.891-.237l8.8-1.467c.64-.106.961-.16 1.211-.067a1 1 0 0 1 .52.44c.132.231.132.556.132 1.206V16M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0m12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0" />
  </svg>
);
export const SvgPackageCheck: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPackageCheck" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20.5 7.278 12 12m0 0L3.5 7.278M12 12v9.5m2-.611-1.223.68c-.284.157-.425.236-.575.267a1 1 0 0 1-.403 0c-.15-.031-.292-.11-.576-.268l-7.4-4.11c-.3-.167-.45-.25-.558-.369a1 1 0 0 1-.215-.364C3 16.573 3 16.401 3 16.06V7.942c0-.343 0-.514.05-.667a1 1 0 0 1 .215-.364c.109-.119.258-.202.558-.368l7.4-4.111c.284-.158.425-.237.576-.267a1 1 0 0 1 .402 0c.15.03.292.11.576.267l7.4 4.11c.3.167.45.25.558.369a1 1 0 0 1 .214.364c.051.153.051.324.051.667V12.5m-13.5-8 9 5M16 18l2 2 4-4" />
  </svg>
);
export const SvgPalmTree01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPalmTree01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 20s-1.19-.47-2-.698c-2.56-.722-4.78-.012-7 .698m-9 0s1.19.47 2 .698q.38.107.751.174M12.25 6c-3.021-.767-5.908-.278-9.75.5 5.564-6.257 8.017-4.529 10-.5 3.54-4.21 7.022-5.089 9.5.5-3.418-.917-6.334-1.302-9.75-.5m0 0v3.224m0-3.224c7.445 1.767 8.606 3.59 6.25 9-.99-3.032-1.987-4.535-4.494-5.35M12.25 6C5.722 8.016 3.197 10.009 6 15c1.07-2.83 2.13-4.519 4.5-5.35m1.75-.426a10 10 0 0 0-1.75.425m1.75-.425c.658.118 1.24.257 1.756.425m-3.506 0c.135 4.92-1.044 7.338-4.749 11.223m0 0C8 21.279 10 20.64 12 20m0 0c1.52-3.97 2.103-6.219 2.006-10.35" />
  </svg>
);
export const SvgPaperclip: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPaperclip" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m21.153 10.9-9.016 9.015a5.25 5.25 0 0 1-7.425-7.425l9.016-9.015a3.5 3.5 0 0 1 4.95 4.95l-8.662 8.662a1.75 1.75 0 1 1-2.475-2.475l7.601-7.602" strokeWidth={1.5} />
  </svg>
);
export const SvgPercent02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPercent02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 5 5 19M9 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0" />
  </svg>
);
export const SvgPhone: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPhone" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M8.38 8.853a14.6 14.6 0 0 0 2.847 4.01 14.6 14.6 0 0 0 4.01 2.846c.124.06.187.09.265.113.28.082.625.023.862-.147.067-.048.124-.105.239-.22.35-.349.524-.524.7-.638a2 2 0 0 1 2.18 0c.176.114.35.29.7.639l.195.195c.532.531.797.797.942 1.082a2 2 0 0 1 0 1.806c-.145.285-.41.55-.942 1.082l-.157.158c-.53.53-.795.794-1.155.997-.4.224-1.02.385-1.478.384-.413-.001-.695-.081-1.26-.242a19.04 19.04 0 0 1-8.283-4.873A19.04 19.04 0 0 1 3.17 7.761c-.16-.564-.24-.846-.241-1.26a3.4 3.4 0 0 1 .384-1.478c.202-.36.467-.624.997-1.154l.157-.158c.532-.531.798-.797 1.083-.941a2 2 0 0 1 1.805 0c.286.144.551.41 1.083.941l.195.195c.35.35.524.525.638.7a2 2 0 0 1 0 2.18c-.114.177-.289.351-.638.701-.115.114-.172.171-.22.238-.17.238-.228.582-.147.862.023.08.053.142.113.266" strokeWidth={1.5} />
  </svg>
);
export const SvgPieChart05: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPieChart05" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="M12 2a10 10 0 0 1 8.09 4.122L12 12z" /><path d="M21.542 9c.298.947.458 1.955.458 3 0 5.523-4.477 10-10 10S2 17.523 2 12c0-4.478 2.943-8.268 7-9.542" /></g>
  </svg>
);
export const SvgPlane: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPlane" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M17.745 2.813a2.483 2.483 0 0 1 3.58 3.442l-2.78 2.91c-.217.228-.326.342-.393.475a1 1 0 0 0-.104.38c-.01.148.025.302.096.61l1.728 7.487c.072.315.109.473.097.625a1 1 0 0 1-.11.387c-.072.136-.186.25-.415.479l-.37.37c-.607.607-.91.91-1.22.965a1 1 0 0 1-.77-.182c-.253-.188-.389-.595-.66-1.408l-2.01-6.029-3.345 3.345c-.2.2-.3.3-.367.417a1 1 0 0 0-.118.337c-.02.133-.005.274.026.554l.184 1.654c.03.28.046.42.025.554a1 1 0 0 1-.118.337c-.067.117-.167.217-.366.417l-.198.197c-.473.473-.71.71-.972.778a1 1 0 0 1-.69-.068c-.244-.118-.43-.397-.8-.953L6.106 18.54c-.066-.1-.1-.15-.138-.194a1 1 0 0 0-.111-.112c-.045-.038-.095-.071-.194-.138L3.31 16.528c-.557-.371-.835-.557-.954-.801a1 1 0 0 1-.068-.69c.069-.262.305-.499.778-.972l.198-.197c.2-.2.3-.3.417-.366a1 1 0 0 1 .336-.119c.134-.02.274-.005.555.026l1.653.184c.28.03.421.046.555.025a1 1 0 0 0 .336-.118c.118-.067.218-.166.417-.366l3.346-3.346-6.03-2.01c-.813-.27-1.22-.406-1.407-.659a1 1 0 0 1-.182-.77c.055-.31.358-.613.964-1.22l.37-.37c.23-.23.344-.344.48-.415a1 1 0 0 1 .386-.11c.153-.012.31.024.626.097l7.459 1.721c.31.072.465.108.614.097a1 1 0 0 0 .412-.122c.132-.072.242-.186.464-.415z" strokeWidth={1.5} />
  </svg>
);
export const SvgPrinter: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgPrinter" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M18 7V5.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C16.48 2 15.92 2 14.8 2H9.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C6 3.52 6 4.08 6 5.2V7m0 11c-.93 0-1.395 0-1.776-.102a3 3 0 0 1-2.122-2.121C2 15.395 2 14.93 2 14v-2.2c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C4.28 7 5.12 7 6.8 7h10.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C22 9.28 22 10.12 22 11.8V14c0 .93 0 1.395-.102 1.777a3 3 0 0 1-2.121 2.12C19.395 18 18.93 18 18 18m-3-7.5h3M9.2 22h5.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C18 20.48 18 19.92 18 18.8v-1.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C16.48 14 15.92 14 14.8 14H9.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C6 15.52 6 16.08 6 17.2v1.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C7.52 22 8.08 22 9.2 22" strokeWidth={1.5} />
  </svg>
);
export const SvgQuestionTransaction: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgQuestionTransaction" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="m14 22-2-2-2.75 2-2.5-2L4 22V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8v4.7M8 8h8m-8 4h5m-5 4h2m6.48-.03c.177-.501.528-.923.989-1.192a2.28 2.28 0 0 1 2.881.49c.345.406.534.92.533 1.451 0 1.5-2.266 2.249-2.266 2.249m.03 3h.01" />
  </svg>
);
export const SvgRefreshCw04: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgRefreshCw04" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 5.126A8.5 8.5 0 0 1 12 20.5h-.5M7 18.874A8.5 8.5 0 0 1 12 3.5h.5m.5 18.9-2-2 2-2M11 5.6l2-2-2-2" />
  </svg>
);
export const SvgSale03: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgSale03" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 9h.01M15 15h.01M16 8l-8 8m9.901-11.001c.206.498.601.893 1.1 1.1l1.744.723a2.033 2.033 0 0 1 1.1 2.656l-.722 1.744a2.03 2.03 0 0 0 0 1.556l.722 1.744a2.033 2.033 0 0 1-1.1 2.656L19 17.902A2.03 2.03 0 0 0 17.9 19l-.723 1.745a2.03 2.03 0 0 1-2.656 1.1l-1.744-.722a2.03 2.03 0 0 0-1.555 0l-1.745.723a2.033 2.033 0 0 1-2.654-1.1L6.1 19.001A2.03 2.03 0 0 0 5 17.9l-1.744-.723a2.033 2.033 0 0 1-1.1-2.654l.721-1.744a2.03 2.03 0 0 0 0-1.556l-.722-1.746a2.033 2.033 0 0 1 1.1-2.657L5 6.098c.498-.206.893-.6 1.1-1.098l.723-1.745a2.033 2.033 0 0 1 2.656-1.1l1.744.722a2.03 2.03 0 0 0 1.555-.001l1.746-.72a2.03 2.03 0 0 1 2.655 1.1l.723 1.746zM9.5 9a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0m6 6a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" />
  </svg>
);
export const SvgScales02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgScales02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.5 13h6m7 0h6M12 7v14m0-14a2.5 2.5 0 0 0 2.5-2.5M12 7a2.5 2.5 0 0 1-2.5-2.5M4 21h16M4 4.5h5.5m0 0a2.5 2.5 0 0 1 5 0m0 0H20M8.88 14.336C8.48 15.871 7.12 17 5.5 17s-2.98-1.13-3.38-2.664c-.033-.125-.05-.188-.05-.438a3 3 0 0 1 .105-.653c.08-.237.167-.371.34-.64L5.5 8l2.986 4.606c.173.268.26.402.34.639.05.145.107.5.106.653-.002.25-.018.313-.051.438m13 0C21.48 15.871 20.12 17 18.5 17s-2.98-1.13-3.38-2.664c-.033-.125-.05-.188-.05-.438-.002-.154.055-.508.105-.653.08-.237.167-.371.34-.64L18.5 8l2.986 4.606c.173.268.26.402.34.639.05.145.107.5.106.653-.002.25-.018.313-.051.438" />
  </svg>
);
export const SvgScissors02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgScissors02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4.5 8.6 21 17m0-10L4.5 15.4M6 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6m0 12a3 3 0 1 1 0 6 3 3 0 0 1 0-6" strokeWidth={1.5} />
  </svg>
);
export const SvgShieldTick: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgShieldTick" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m9 11.5 2 2L15.5 9m4.5 3c0 4.909-5.354 8.479-7.302 9.615-.221.13-.332.194-.488.227a1.1 1.1 0 0 1-.42 0c-.156-.033-.267-.098-.488-.227C9.354 20.479 4 16.909 4 12V7.218c0-.8 0-1.2.13-1.543a2 2 0 0 1 .548-.79c.276-.242.65-.383 1.398-.664l5.362-2.01c.208-.078.312-.117.419-.133a1 1 0 0 1 .286 0c.107.016.21.055.419.133l5.362 2.01c.748.281 1.122.422 1.398.665a2 2 0 0 1 .547.789c.131.343.131.743.131 1.543z" strokeWidth={1.5} />
  </svg>
);
export const SvgShoppingCart: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgShoppingCart03" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M5 14h13.136c1.013 0 1.52 0 1.922-.189a2 2 0 0 0 .858-.768c.232-.38.288-.883.4-1.89l.585-5.265c.034-.307.051-.46.002-.58a.5.5 0 0 0-.22-.246C21.57 5 21.416 5 21.106 5H4.5M2 2h1.248c.265 0 .397 0 .5.05a.5.5 0 0 1 .217.204c.057.1.065.232.082.496l.906 14.5c.017.264.025.396.082.496a.5.5 0 0 0 .216.204c.104.05.236.05.5.05H19M7.5 21.5h.01m8.99 0h.01M8 21.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0m9 0a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" strokeWidth={1.5} />
  </svg>
);
export const SvgStars01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgStars01" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="m6.5 13 .784 1.569c.266.53.399.796.576 1.026a3 3 0 0 0 .545.545c.23.177.495.31 1.026.576L11 17.5l-1.569.785c-.53.265-.796.398-1.026.575a3 3 0 0 0-.545.545c-.177.23-.31.495-.576 1.026L6.5 22l-.784-1.569c-.266-.53-.399-.796-.576-1.026a3 3 0 0 0-.545-.545c-.23-.177-.495-.31-1.026-.575L2 17.5l1.569-.784c.53-.266.796-.399 1.026-.576a3 3 0 0 0 .545-.545c.177-.23.31-.495.576-1.026zM15 2l1.179 3.064c.282.734.423 1.1.642 1.409a3 3 0 0 0 .706.706c.309.22.675.36 1.409.642L22 9l-3.064 1.179c-.734.282-1.1.423-1.409.642a3 3 0 0 0-.706.706c-.22.309-.36.675-.642 1.409L15 16l-1.179-3.064c-.282-.734-.423-1.1-.642-1.409a3 3 0 0 0-.706-.706c-.309-.22-.675-.36-1.409-.642L8 9l3.064-1.179c.734-.282 1.1-.423 1.409-.642a3 3 0 0 0 .706-.706c.22-.309.36-.675.642-1.409z" /></g>
  </svg>
);
export const SvgStand: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgStand" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="m9 17-5 5m11-5 5 5M12 2v2m0 18v-5m-6.8 0h13.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 15.48 22 14.92 22 13.8V7.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 4 19.92 4 18.8 4H5.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C2 5.52 2 6.08 2 7.2v6.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C3.52 17 4.08 17 5.2 17" />
  </svg>
);
export const SvgSwitchHorizontal01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgSwitchHorizontal01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M20 17H4m0 0 4-4m-4 4 4 4M4 7h16m0 0-4-4m4 4-4 4" strokeWidth={1.5} />
  </svg>
);
export const SvgSwitchVertical01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgSwitchVertical01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M17 4v16m0 0-4-4m4 4 4-4M7 20V4m0 0L3 8m4-4 4 4" strokeWidth={1.5} />
  </svg>
);
export const SvgTagDollar: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTagDollar" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.5 6.5h.01M14 9h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6V8m0 7h-2m2 0v1m9.757-10.8v4.475c0 .489 0 .733-.055.963a2 2 0 0 1-.24.579c-.123.201-.296.374-.642.72l-7.668 7.669c-1.189 1.188-1.783 1.782-2.468 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108M18 6.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" />
  </svg>
);
export const SvgTool01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTool01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M15.631 7.631c-.396-.396-.594-.594-.668-.822a1 1 0 0 1 0-.618c.074-.228.272-.426.668-.822L18.47 2.53a6 6 0 0 0-8.3 6.895c.12.49.179.734.168.888a.85.85 0 0 1-.11.392c-.07.138-.207.274-.48.547L3.5 17.5a2.121 2.121 0 0 0 3 3l6.248-6.248c.273-.273.41-.41.547-.48a.85.85 0 0 1 .392-.11c.154-.011.399.049.888.168q.687.168 1.425.17a6 6 0 0 0 5.47-8.47L18.63 8.37c-.396.396-.594.594-.822.668a1 1 0 0 1-.618 0c-.228-.074-.426-.272-.822-.668z" strokeWidth={1.5} />
  </svg>
);
export const SvgTrademark: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTrademark" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6.25 8v8m0-8h3m-3 0h-3m9 8V8h1l3 7 3-7h1v8" />
  </svg>
);
export const SvgTrademarkArrowDown: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTrademarkArrowDown" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5 11v8m0-8h3m-3 0H2m9 8v-8h1l3 7 3-7h1v8M18 7l2 2m0 0 2-2m-2 2V3" />
  </svg>
);
export const SvgTransaction: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTransaction" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="M4 6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8V22l-2.75-2-2.5 2L12 20l-2.75 2-2.5-2L4 22zM8 8h8M8 12h5M8 16h2" /></g>
  </svg>
);
export const SvgTranslate01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTranslate01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M12.913 17h7.174m-7.174 0L11 21m1.913-4 2.865-5.991c.231-.483.347-.724.505-.8a.5.5 0 0 1 .434 0c.158.076.274.317.505.8L20.087 17m0 0L22 21M2 5h6m0 0h3.5M8 5V3m3.5 2H14m-2.5 0c-.496 2.957-1.647 5.636-3.334 7.884M10 14a9.4 9.4 0 0 1-1.834-1.116m0 0C6.813 11.848 5.603 10.427 5 9m3.166 3.884A17.3 17.3 0 0 1 2 18" strokeWidth={1.5} />
  </svg>
);
export const SvgTrendDown01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTrendDown01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m22 17-7.869-7.869c-.396-.396-.594-.594-.822-.668a1 1 0 0 0-.618 0c-.228.074-.426.272-.822.668L9.13 11.87c-.396.396-.594.594-.822.668a1 1 0 0 1-.618 0c-.228-.074-.426-.272-.822-.668L2 7m20 10h-7m7 0v-7" strokeWidth={1.5} />
  </svg>
);
export const SvgTrendUp01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTrendUp01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="m22 7-7.869 7.869c-.396.396-.594.594-.822.668a1 1 0 0 1-.618 0c-.228-.074-.426-.272-.822-.668L9.13 12.13c-.396-.396-.594-.594-.822-.668a1 1 0 0 0-.618 0c-.228.074-.426.272-.822.668L2 17M22 7h-7m7 0v7" strokeWidth={1.5} />
  </svg>
);
export const SvgTv04: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgTv04" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="m17 3-5 4-5-4m12 8h.01M19 14h.01M19 17h.01M6.8 21h10.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C22 18.72 22 17.88 22 16.2v-4.4c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C19.72 7 18.88 7 17.2 7H6.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C2 9.28 2 10.12 2 11.8v4.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C4.28 21 5.12 21 6.8 21m-.04-3h7.48c.616 0 .924 0 1.16-.145.206-.128.375-.332.48-.583.12-.285.12-.659.12-1.405v-3.734c0-.746 0-1.12-.12-1.405a1.24 1.24 0 0 0-.48-.583C15.163 10 14.855 10 14.24 10H6.76c-.616 0-.924 0-1.16.145a1.24 1.24 0 0 0-.48.583c-.12.285-.12.659-.12 1.405v3.734c0 .746 0 1.12.12 1.405.105.25.274.455.48.583.236.145.544.145 1.16.145" />
  </svg>
);
export const SvgUploadCloud01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgUploadCloud01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M4 16.242A4.5 4.5 0 0 1 6.08 8.02a6.002 6.002 0 0 1 11.84 0A4.5 4.5 0 0 1 20 16.242M8 16l4-4m0 0 4 4m-4-4v9" strokeWidth={1.5} />
  </svg>
);
export const SvgUserCoins01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgUserCoins01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 15.5H7.5c-1.396 0-2.093 0-2.661.172a4 4 0 0 0-2.667 2.667C2 18.907 2 19.604 2 21m20-4.783c0 .673-1.567 1.218-3.5 1.218S15 16.89 15 16.217m7 0C22 15.545 20.433 15 18.5 15s-3.5.545-3.5 1.217m7 0v4.566C22 21.455 20.433 22 18.5 22s-3.5-.545-3.5-1.217v-4.566m7 2.283c0 .672-1.567 1.217-3.5 1.217S15 19.172 15 18.5m-.5-11a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0" />
  </svg>
);
export const SvgUserDollar: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgUserDollar" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14 15.5H7.5c-1.396 0-2.093 0-2.661.172a4 4 0 0 0-2.667 2.667C2 18.907 2 19.604 2 21m20-8.75h-2.5m0 0h-.625a1.875 1.875 0 0 0 0 3.75h1.25a1.875 1.875 0 0 1 0 3.75H19.5m0-7.5V11m0 8.75H17m2.5 0V21m-5-13.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0" />
  </svg>
);
export const SvgUsers02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgUsers02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M16 3.468a4.5 4.5 0 0 1 0 8.064m2 5.234c1.512.684 2.873 1.799 4 3.234M2 20c1.946-2.477 4.59-4 7.5-4s5.554 1.523 7.5 4M14 7.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0" strokeWidth={1.5} />
  </svg>
);
export const SvgWallet02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgWallet02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M16 8V4.5c0-.831 0-1.247-.175-1.502a1 1 0 0 0-.657-.42c-.306-.053-.683.121-1.438.47L4.858 7.142c-.673.31-1.01.466-1.257.707a2 2 0 0 0-.487.76C3 8.936 3 9.307 3 10.048V15m13.5-.5h.01M3 11.2v6.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 21 5.08 21 6.2 21h11.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C21 19.48 21 18.92 21 17.8v-6.6c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C19.48 8 18.92 8 17.8 8H6.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C3 9.52 3 10.08 3 11.2m14 3.3a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0" strokeWidth={1.5} />
  </svg>
);
export const SvgWallet05: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgWallet05" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M19 10H5m14 0 1.864 3.107c.418.696.627 1.044.735 1.42a3 3 0 0 1 .113 1.023c-.025.389-.153.774-.41 1.544l-.208.624c-.393 1.18-.59 1.77-.955 2.207a3 3 0 0 1-1.203.867c-.53.208-1.151.208-2.396.208H7.46c-1.244 0-1.866 0-2.396-.208a3 3 0 0 1-1.203-.867c-.365-.437-.562-1.027-.955-2.207l-.208-.624c-.257-.77-.385-1.155-.41-1.545a3 3 0 0 1 .113-1.023c.108-.375.317-.723.735-1.42L5 10m14 0 .417-1.46c.198-.693.297-1.039.22-1.313a1 1 0 0 0-.436-.577c-.242-.15-.602-.15-1.322-.15H6.12c-.72 0-1.08 0-1.322.15a1 1 0 0 0-.435.577c-.078.274.021.62.219 1.313L5 10m7-3.5H8.464c-.52 0-1.02-.21-1.389-.586C6.707 5.54 6.5 5.03 6.5 4.5s.207-1.04.575-1.414a1.95 1.95 0 0 1 1.39-.586c2.75 0 3.535 4 3.535 4m0 0h3.536c.52 0 1.02-.21 1.389-.586.368-.375.575-.884.575-1.414s-.207-1.04-.575-1.414a1.95 1.95 0 0 0-1.39-.586c-2.75 0-3.535 4-3.535 4" strokeWidth={1.5} />
  </svg>
);
export const SvgTags: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 31 30" data-name="SvgTags" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="M16.257 11h-.01m6.01-2.8v4.475c0 .489 0 .733-.055.963-.049.204-.13.4-.24.579-.123.201-.296.374-.642.72l-7.669 7.669c-1.188 1.188-1.782 1.782-2.467 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108m-6.5 2.8a.5.5 0 1 0 1 0 .5.5 0 0 0-1 0" /><path d="M22.237 5.563c1.12 0 1.68 0 2.108.217a2 2 0 0 1 .874.875c.218.427.218.987.218 2.108v4.474c0 .49 0 .734-.055.964a2 2 0 0 1-.24.578c-.123.202-.296.375-.642.72l-6.848 7.107c-1.188 1.188-1.783 1.782-2.467 2.004a3 3 0 0 1-1.855 0c-.685-.222-.33-.11-.83-.61" /><path d="M25.392 6.281c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108v4.475c0 .489 0 .734-.055.964q-.075.308-.24.578c-.123.202-.296.375-.642.72l-6.003 6.387c-1.188 1.188-1.783 1.782-2.468 2.005a3 3 0 0 1-1.854 0c-.685-.223-.33-.111-.83-.611" /></g>
  </svg>
);
export const SvgElectrical01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgElectrical01" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}><path d="m18.027 11.836.766.778c.429.428.442 1.108.031 1.52-.411.41-1.091.397-1.52-.031l-.22-.221-1.171 1.17c-1.616 1.616-4.17 1.861-6.17.632l-4.15 4.15a.306.306 0 0 1-.433-.008l-1.33-1.33a.306.306 0 0 1-.008-.432l4.15-4.15c-1.229-2-.984-4.555.632-6.17l1.17-1.171-.22-.221c-.429-.428-.442-1.108-.03-1.52.41-.41 1.09-.397 1.519.031l2.325 2.325 3.1 3.1-.003.002zM13.074 6.504l4.093-4.093M17.262 10.51l4.092-4.093" /></g>
  </svg>
);
export const SvgFilterFunnel02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgFilterFunnel02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M3.386 5.667C2.63 4.822 2.25 4.399 2.237 4.04a1 1 0 0 1 .363-.811C2.877 3 3.444 3 4.578 3h14.843c1.134 0 1.702 0 1.979.229a1 1 0 0 1 .362.81c-.014.36-.392.783-1.148 1.628l-5.707 6.377c-.15.169-.226.253-.28.35a1 1 0 0 0-.103.27c-.024.108-.024.221-.024.447v5.347c0 .196 0 .294-.032.378a.5.5 0 0 1-.132.196c-.067.06-.158.097-.34.17l-3.4 1.36c-.367.146-.55.22-.698.189a.5.5 0 0 1-.315-.213c-.083-.126-.083-.324-.083-.72v-6.707c0-.226 0-.339-.024-.446a1 1 0 0 0-.104-.272c-.054-.096-.13-.18-.28-.349z" strokeWidth={1.5} />
  </svg>
);
export const SvgFilterFunnel02Solid: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgFilterFunnel02Solid" {...props}>
    <path fill="currentColor" fillRule="evenodd" d="M4.534 2h14.933c.528 0 .992 0 1.355.033.349.031.827.105 1.215.425a2 2 0 0 1 .725 1.621c-.02.503-.284.909-.493 1.19-.218.292-.527.637-.88 1.031l-5.736 6.411c-.08.09-.12.135-.149.17l-.002.002v.003a6 6 0 0 0-.002.225v5.385c.002.138.005.423-.094.69a1.5 1.5 0 0 1-.397.586c-.21.19-.477.294-.605.344l-.035.014-3.428 1.37c-.16.064-.335.135-.49.181a1.5 1.5 0 0 1-.756.05 1.5 1.5 0 0 1-.945-.64 1.5 1.5 0 0 1-.235-.721c-.015-.161-.015-.35-.015-.522v-6.737c0-.12 0-.181-.002-.225v-.003l-.002-.003a6 6 0 0 0-.149-.169L2.641 6.334l-.03-.034c-.352-.394-.661-.739-.88-1.032-.208-.28-.473-.686-.493-1.189a2 2 0 0 1 .725-1.621c.388-.32.867-.394 1.215-.425C3.542 2 4.005 2 4.534 2" clipRule="evenodd" />
  </svg>
);
export const SvgFile02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgFile02" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M14 11H8m2 4H8m8-8H8m12-.2v10.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C17.72 22 16.88 22 15.2 22H8.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C4 19.72 4 18.88 4 17.2V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8" strokeWidth={1.5} />
  </svg>
);
export const SvgBarChartSlash01: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgBarChartSlash01" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 7H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 7.76 3 8.04 3 8.6v8.5M9 21H4.6c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.181-.119M9 21h6m-6 0v-5.3m6-4.7h4.4c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437c.11.214.11.494.11 1.054v6.8c0 .56 0 .84-.11 1.054a1 1 0 0 1-.437.437C20.24 21 19.96 21 19.4 21H15m0 0V10.3M2 22l1.365-1.228M22 4l-7 6.3m0 0-6 5.4m0 0-5.635 5.072M9 11.7V4.6c0-.56 0-.84.11-1.054a1 1 0 0 1 .436-.437C9.76 3 10.04 3 10.6 3h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437c.11.214.11.494.11 1.054v1.7" />
  </svg>
);
export const SvgChevronDownSolid: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgChevronDownSolid" {...props}>
    <path fill="currentColor" fillRule="evenodd" d="m17.447 10.484-.014.013-4.165 3.908c-.12.113-.232.218-.336.298a1.3 1.3 0 0 1-.478.24c-.29.076-.617.076-.908 0a1.3 1.3 0 0 1-.478-.24 5 5 0 0 1-.336-.298l-4.18-3.92a6 6 0 0 1-.37-.369c-.092-.105-.196-.25-.18-.42.02-.216.191-.415.467-.546.216-.102.467-.128.658-.14.191-.01.43-.01.695-.01h8.356c.265 0 .504 0 .695.01.191.012.442.038.658.14.276.13.447.33.467.547.016.169-.088.314-.18.42s-.223.229-.37.367" clipRule="evenodd" />
  </svg>
);

export const SvgOther: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgOther" {...props}>
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 2a10 10 0 0 1 8.09 4.122L12 12z" />
    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21.542 9c.298.947.458 1.955.458 3 0 5.523-4.477 10-10 10S2 17.523 2 12c0-4.477 2.943-8.268 7-9.542" />
  </svg>
);

export const KIRA_ICON_CHOICES: string[] = [
  "Accounting01",
  "Announcement04",
  "Archive",
  "Award03",
  "BagDollar01",
  "Bank",
  "BankCheck",
  "BankDollar",
  "BankNote03",
  "BankNoteScissors01",
  "Briefcase02",
  "Brush01",
  "Building07",
  "BuildingArrowDown01",
  "BuildingStar01",
  "Bus",
  "Calculator",
  "Calendar",
  "CalendarDollar01",
  "CalendarHeart01",
  "CalendarKey01",
  "CalendarShield01",
  "Camera01",
  "CameraLens",
  "Car01",
  "Certificate01",
  "ClockDollar",
  "Cloud01",
  "CodeSnippet02",
  "CoinsHand",
  "CoinsHand02",
  "CoinsHeart01",
  "CoinsPlus01",
  "CoinsStacked03",
  "Couch",
  "CouchArrowDown",
  "CreditCard02",
  "CreditCardCheck",
  "CreditCardScissors",
  "CurrencyDollar",
  "Dataflow04",
  "Diamond01",
  "DollarHand",
  "DollarTransaction",
  "EnvelopeDollar01",
  "Gift02",
  "Glasses02",
  "GlassFork01",
  "Globe02",
  "GlobeArrowDown01",
  "HandShakeDollar01",
  "Heart",
  "HeartHand",
  "HeartHand02",
  "Home03",
  "HomeZap",
  "Hourglass01",
  "Iou",
  "KeyHand",
  "Laptop03",
  "LaptopArrowDown01",
  "LaptopCloud01",
  "Lightbulb05",
  "LightbulbArrowDown01",
  "LockDollar01",
  "Microscope",
  "MicroscopeArrowDown01",
  "MoneyBag",
  "MoneyBagAlert",
  "MusicNote01",
  "PackageCheck",
  "PalmTree01",
  "Paperclip",
  "Percent02",
  "Phone",
  "PieChart05",
  "Plane",
  "Printer",
  "QuestionTransaction",
  "RefreshCw04",
  "Sale03",
  "Scales02",
  "Scissors02",
  "ShieldTick",
  "ShoppingCart",
  "Stars01",
  "Stand",
  "SwitchHorizontal01",
  "SwitchVertical01",
  "TagDollar",
  "Tool01",
  "Trademark",
  "TrademarkArrowDown",
  "Transaction",
  "Translate01",
  "TrendDown01",
  "TrendUp01",
  "Tv04",
  "UploadCloud01",
  "UserCoins01",
  "UserDollar",
  "Users02",
  "Wallet02",
  "Wallet05"
];

export const KIRA_ICON_SEARCH_TERMS: Record<string, string> = {
  "Accounting01": "accounting ledger tax",
  "Announcement04": "announcement megaphone sales marketing pr",
  "Archive": "archive storage records files box",
  "Award03": "award trophy professional fees ribbon",
  "BagDollar01": "bag dollar revenue income cogs cost of revenue",
  "Bank": "bank checking savings accounts treasury",
  "BankCheck": "bank check payments transactions",
  "BankDollar": "bank dollar fees checking savings accounts treasury",
  "BankNote03": "bank note commissions dollar bill",
  "BankNoteScissors01": "bank note scissors dollar bill",
  "Briefcase02": "briefcase recruiting vacation pto hiring",
  "Brush01": "brush paint art creative design",
  "Building07": "building office facilities rent lease",
  "BuildingArrowDown01": "building office arrow down amortization",
  "BuildingStar01": "building star leasehold improvements office",
  "Bus": "bus transportation ground travel",
  "Calculator": "calculator math accounting finance plus minus",
  "Calendar": "calendar date time schedule event",
  "CalendarDollar01": "calendar dollar prepaid expenses accrued expenses deferred",
  "CalendarHeart01": "calendar heart prepaid benefits",
  "CalendarKey01": "calendar key prepaid rent",
  "CalendarShield01": "calendar shield prepaid insurance",
  "Camera01": "camera photography video recording pictures",
  "CameraLens": "camera photography video recording pictures",
  "Car01": "car transportation ground travel parking",
  "Certificate01": "certificate award equity stock safes treasury",
  "ClockDollar": "clock dollar deferred time",
  "Cloud01": "cloud hosting storage server computing",
  "CodeSnippet02": "code development programming software engineering",
  "CoinsHand": "coins hand accounts receivable revenue income",
  "CoinsHand02": "coins hand accounts payable tax payroll",
  "CoinsHeart01": "coins heart goodwill donation",
  "CoinsPlus01": "coins plus capital income revenue",
  "CoinsStacked03": "coins stacked assets gold tax",
  "Couch": "couch fixed assets furniture chair",
  "CouchArrowDown": "couch fixed assets furniture chair arrow down amortization",
  "CreditCard02": "credit card",
  "CreditCardCheck": "credit card check rewards",
  "CreditCardScissors": "credit card scissors payment processing fees",
  "CurrencyDollar": "currency dollar money",
  "Dataflow04": "dataflow org chart operations hierarchy",
  "Diamond01": "diamond raw materials gem",
  "DollarHand": "dollar hand loans give payment",
  "DollarTransaction": "dollar transaction receipt expenses",
  "EnvelopeDollar01": "envelope dollar retained earnings",
  "Gift02": "gift bonuses present promotional items",
  "Glasses02": "glasses reading vision eye sight",
  "GlassFork01": "glass fork meals food catering",
  "Globe02": "globe domain world",
  "GlobeArrowDown01": "globe domain world arrow down amortization",
  "HandShakeDollar01": "handshake dollar partner hands",
  "Heart": "heart love charity donation benefits",
  "HeartHand": "heart hand benefits",
  "HeartHand02": "heart hand benefits payable",
  "Home03": "home lodging building house",
  "HomeZap": "home zap utilities building house",
  "Hourglass01": "hourglass work in progress",
  "Iou": "iou liable liabilities owe",
  "KeyHand": "key hand rent lease property",
  "Laptop03": "laptop computer software applications",
  "LaptopArrowDown01": "laptop computer arrow down amortization",
  "LaptopCloud01": "laptop cloud applications software",
  "Lightbulb05": "lightbulb idea intangible assets",
  "LightbulbArrowDown01": "lightbulb arrow down idea intangible assets amortization",
  "LockDollar01": "lock dollar security deposits secure",
  "Microscope": "microscope science research",
  "MicroscopeArrowDown01": "microscope science research arrow down amortization",
  "MoneyBag": "money bag debt dollar",
  "MoneyBagAlert": "money bag alert doubtful bad",
  "MusicNote01": "music note entertainment",
  "PackageCheck": "package check box inventory goods",
  "PalmTree01": "palm tree vacation pto trip travel",
  "Paperclip": "paperclip office supplies materials",
  "Percent02": "percent interest dividends discount sale",
  "Phone": "phone cell communication call contact telecommunications",
  "PieChart05": "pie chart other income",
  "Plane": "plane airplane travel airfare fly transportation",
  "Printer": "printer printing documents paper ink",
  "QuestionTransaction": "question transaction uncategorized unknown other",
  "RefreshCw04": "refresh arrows subscription revenue",
  "Sale03": "sale discount refunds percentage",
  "Scales02": "scales legal",
  "Scissors02": "scissors taxes fees deduction",
  "ShieldTick": "shield tick insurance security",
  "ShoppingCart": "shopping cart retail grocery store",
  "Stars01": "stars rating reviews feedback ai",
  "Stand": "stand presentation conference trade show meeting",
  "SwitchHorizontal01": "switch horizontal arrows clearing reimbursements",
  "SwitchVertical01": "switch vertical comprehensive income arrows",
  "TagDollar": "tag dollar sales revenue income",
  "Tool01": "tool wrench repairs maintenance",
  "Trademark": "trademark patents copyright",
  "TrademarkArrowDown": "trademark patents copyright arrow down amortization",
  "Transaction": "transaction revenue income receipt",
  "Translate01": "translate language international global",
  "TrendDown01": "trend down depreciation amortization arrow",
  "TrendUp01": "trend up investments arrow",
  "Tv04": "tv advertising pr marketing",
  "UploadCloud01": "upload cloud hosting fees arrow",
  "UserCoins01": "user coins owner person contributions equity",
  "UserDollar": "user dollar person payroll wages cost of labor salary",
  "Users02": "users person people consultants contractors",
  "Wallet02": "wallet assets",
  "Wallet05": "wallet memberships dues purse"
};

export const KIRA_PICKER_ICONS: Record<string, KiraSvg> = {
  Accounting01: SvgAccounting01,
  Announcement04: SvgAnnouncement04,
  Archive: SvgArchive,
  Award03: SvgAward03,
  BagDollar01: SvgBagDollar01,
  Bank: SvgBank,
  BankCheck: SvgBankCheck,
  BankDollar: SvgBankDollar,
  BankNote03: SvgBankNote03,
  BankNoteScissors01: SvgBankNoteScissors01,
  Briefcase02: SvgBriefcase02,
  Brush01: SvgBrush01,
  Building07: SvgBuilding07,
  BuildingArrowDown01: SvgBuildingArrowDown01,
  BuildingStar01: SvgBuildingStar01,
  Bus: SvgBus,
  Calculator: SvgCalculator,
  Calendar: SvgCalendar,
  CalendarDollar01: SvgCalendarDollar01,
  CalendarHeart01: SvgCalendarHeart01,
  CalendarKey01: SvgCalendarKey01,
  CalendarShield01: SvgCalendarShield01,
  Camera01: SvgCamera01,
  CameraLens: SvgCameraLens,
  Car01: SvgCar01,
  Certificate01: SvgCertificate01,
  ClockDollar: SvgClockDollar,
  Cloud01: SvgCloud01,
  CodeSnippet02: SvgCodeSnippet02,
  CoinsHand: SvgCoinsHand,
  CoinsHand02: SvgCoinsHand02,
  CoinsHeart01: SvgCoinsHeart01,
  CoinsPlus01: SvgCoinsPlus01,
  CoinsStacked03: SvgCoinsStacked03,
  Couch: SvgCouch,
  CouchArrowDown: SvgCouchArrowDown,
  CreditCard02: SvgCreditCard02,
  CreditCardCheck: SvgCreditCardCheck,
  CreditCardScissors: SvgCreditCardScissors,
  CurrencyDollar: SvgCurrencyDollar,
  Dataflow04: SvgDataflow04,
  Diamond01: SvgDiamond01,
  DollarHand: SvgDollarHand,
  DollarTransaction: SvgDollarTransaction,
  EnvelopeDollar01: SvgEnvelopeDollar01,
  Gift02: SvgGift02,
  Glasses02: SvgGlasses02,
  GlassFork01: SvgGlassFork01,
  Globe02: SvgGlobe02,
  GlobeArrowDown01: SvgGlobeArrowDown01,
  HandShakeDollar01: SvgHandShakeDollar01,
  Heart: SvgHeart,
  HeartHand: SvgHeartHand,
  HeartHand02: SvgHeartHand02,
  Home03: SvgHome03,
  HomeZap: SvgHomeZap,
  Hourglass01: SvgHourglass01,
  Iou: SvgIou,
  KeyHand: SvgKeyHand,
  Laptop03: SvgLaptop03,
  LaptopArrowDown01: SvgLaptopArrowDown01,
  LaptopCloud01: SvgLaptopCloud01,
  Lightbulb05: SvgLightbulb05,
  LightbulbArrowDown01: SvgLightbulbArrowDown01,
  LockDollar01: SvgLockDollar01,
  Microscope: SvgMicroscope,
  MicroscopeArrowDown01: SvgMicroscopeArrowDown01,
  MoneyBag: SvgMoneyBag,
  MoneyBagAlert: SvgMoneyBagAlert,
  MusicNote01: SvgMusicNote01,
  PackageCheck: SvgPackageCheck,
  PalmTree01: SvgPalmTree01,
  Paperclip: SvgPaperclip,
  Percent02: SvgPercent02,
  Phone: SvgPhone,
  PieChart05: SvgPieChart05,
  Plane: SvgPlane,
  Printer: SvgPrinter,
  QuestionTransaction: SvgQuestionTransaction,
  RefreshCw04: SvgRefreshCw04,
  Sale03: SvgSale03,
  Scales02: SvgScales02,
  Scissors02: SvgScissors02,
  ShieldTick: SvgShieldTick,
  ShoppingCart: SvgShoppingCart,
  Stars01: SvgStars01,
  Stand: SvgStand,
  SwitchHorizontal01: SvgSwitchHorizontal01,
  SwitchVertical01: SvgSwitchVertical01,
  TagDollar: SvgTagDollar,
  Tool01: SvgTool01,
  Trademark: SvgTrademark,
  TrademarkArrowDown: SvgTrademarkArrowDown,
  Transaction: SvgTransaction,
  Translate01: SvgTranslate01,
  TrendDown01: SvgTrendDown01,
  TrendUp01: SvgTrendUp01,
  Tv04: SvgTv04,
  UploadCloud01: SvgUploadCloud01,
  UserCoins01: SvgUserCoins01,
  UserDollar: SvgUserDollar,
  Users02: SvgUsers02,
  Wallet02: SvgWallet02,
  Wallet05: SvgWallet05,
};
// Kira' location icon (SvgMarkerPin02), used for Locations.
export const SvgMarkerPin02: KiraSvg = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 24 24" data-name="SvgMarkerPin02" {...props}>
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}>
      <path d="M12 12.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6" />
      <path d="M12 22c2-4 8-6.582 8-12a8 8 0 1 0-16 0c0 5.418 6 8 8 12" />
    </g>
  </svg>
);
