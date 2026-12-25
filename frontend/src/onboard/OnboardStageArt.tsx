import React from "react";
import type { ChartSource, CompanyForm, Software } from "./onboardApi";
import "./OnboardStageArt.css";

export type OnboardStageStep =
  | "firm"
  | "software"
  | "chosen_software"
  | "cutover"
  | "coa_source"
  | "company"
  | "chart_upload"
  | "banks"
  | "other"
  | "invite"
  | "complete";

export interface OnboardStageArtProps {
  step: OnboardStageStep;
  software: Software | "";
  chartSource: ChartSource;
  company: CompanyForm;
  client: boolean;
  cutover?: string;
  firmName?: string;
}

const MONTH_NAME = new Intl.DateTimeFormat("en-US", { month: "long" }).format(new Date());

const getTimelineSteps = (client: boolean): readonly string[] => [
  "Create account",
  "Set up ledger",
  "Create profile",
  client ? "Invite client" : "Connect accounts",
  "Launch Kira",
];

const SPARKLE_SPOTS: ReadonlyArray<{
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;
  size: number;
  delay: string;
}> = [
  { top: "-8px", left: "-10px", size: 18, delay: "0s" },
  { top: "-12px", right: "-8px", size: 20, delay: "0.6s" },
  { bottom: "-10px", left: "14%", size: 14, delay: "1.2s" },
  { bottom: "-9px", right: "10%", size: 16, delay: "1.8s" },
];

const SparkleBurst: React.FC = () => (
  <>
    {SPARKLE_SPOTS.map((spot, i) => (
      <svg
        key={i}
        className="ks-sparkle"
        style={{
          top: spot.top,
          left: spot.left,
          right: spot.right,
          bottom: spot.bottom,
          width: `calc(${spot.size} * var(--u))`,
          height: `calc(${spot.size} * var(--u))`,
          animationDelay: spot.delay,
        }}
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M12 1l2.2 8.8L23 12l-8.8 2.2L12 23l-2.2-8.8L1 12l8.8-2.2z" />
      </svg>
    ))}
  </>
);

/** Skeleton-to-value swap matching Kira' OnboardingTextAnimations blur-in. */
const LiveField: React.FC<{
  text?: string;
  bg: string;
  skelW: number;
  skelH: number;
  radius?: number;
}> = ({ text, bg, skelW, skelH, radius = 4 }) =>
  text?.trim() ? (
    <span key="val" className="ks-live-text">
      {text}
    </span>
  ) : (
    <span
      key="skel"
      className="ks-skel"
      style={{
        background: bg,
        width: `calc(${skelW} * var(--u))`,
        height: `calc(${skelH} * var(--u))`,
        borderRadius: `calc(${radius} * var(--u))`,
      }}
    />
  );

const TimelineStage: React.FC<{ activeIndex: number; client: boolean; checkTag?: string }> = ({
  activeIndex,
  client,
  checkTag,
}) => (
  <div className="ks-timeline">
    {getTimelineSteps(client).map((label, idx) => {
      const done = idx < activeIndex;
      const active = idx === activeIndex;
      const dist = idx - activeIndex;
      const cls = active
        ? "active"
        : done
          ? "done"
          : dist === 1
            ? "upcoming-1"
            : dist === 2
              ? "upcoming-2"
              : "upcoming-3";
      return (
        <div key={label} className="ks-tl-item-wrap">
          {idx > 0 && (
            <div className={`ks-tl-stem ${active || idx === activeIndex + 1 ? "active-edge" : ""}`} />
          )}
          <div className={`ks-tl-pill ${cls}`} style={{ animationDelay: `${idx * 45}ms` }}>
            {active && <SparkleBurst />}
            <span className="ks-tl-badge">
              {done || active ? (
                <svg
                  style={{ width: "calc(18 * var(--u))", height: "calc(18 * var(--u))" }}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg
                  style={{ width: "calc(16 * var(--u))", height: "calc(16 * var(--u))" }}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="5" />
                </svg>
              )}
            </span>
            <span className="ks-tl-label">{label}</span>
            {active && checkTag && <span className="ks-tl-check-tag">{checkTag}</span>}
          </div>
        </div>
      );
    })}
  </div>
);

const CONNECT_TILES = [
  {
    title: "SOC 2 Type II",
    desc: "Bank-grade encryption protecting every ledger record",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "54%", height: "54%" }}>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
    ),
  },
  {
    title: "Read-only access",
    desc: "We never alter your existing source books",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "54%", height: "54%" }}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <polyline points="9 12 11 14 15 10" />
      </svg>
    ),
  },
  {
    title: "Ready in minutes",
    desc: "Guided sync from Bukku into Kira Living Ledger",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "54%", height: "54%" }}>
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    ),
  },
  {
    title: "All your data",
    desc: "Chart of accounts, balances & invoices imported cleanly",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "54%", height: "54%" }}>
        <polygon points="12 2 2 7 12 12 22 7 12 2" />
        <polyline points="2 12 12 17 22 12" />
        <polyline points="2 17 12 22 22 17" />
      </svg>
    ),
  },
] as const;

const ConnectSoftwareStage: React.FC = () => (
  <div className="ks-connect">
    <h3 className="ks-stage-headline">
      Completely seamless—
      <strong>pick up right where you left off.</strong>
    </h3>
    <div className="ks-connect-grid">
      {CONNECT_TILES.map((tile, i) => (
        <div key={tile.title} className="ks-connect-card" style={{ animationDelay: `${i * 55}ms` }}>
          <div className="ks-connect-icon">{tile.icon}</div>
          <div className="ks-connect-title">{tile.title}</div>
          <div className="ks-connect-desc">{tile.desc}</div>
        </div>
      ))}
    </div>
  </div>
);

const CutoverStage: React.FC<{ software: Software | ""; cutover?: string }> = ({
  software,
  cutover,
}) => {
  const srcLabel = software === "bukku" ? "Bukku" : "your prior ledger";
  const srcCode = software === "bukku" ? "bk" : "gl";
  return (
    <div className="ks-cutover">
      <div className="ks-cutover-frame">
        <div className="ks-cutover-left">
          <div className="ks-cutover-line" />
          <div className="ks-cutover-nodes">
            <span className="ks-cutover-node fade">{srcCode}</span>
            <span className="ks-cutover-node mid">{srcCode}</span>
            <span className="ks-cutover-node">{srcCode}</span>
          </div>
        </div>
        <div className="ks-cutover-right">
          <svg
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
            viewBox="0 0 245 348"
            fill="none"
          >
            <path d="M0 174 C70 174 140 90 250 18" stroke="#00ffbe" strokeOpacity="0.45" strokeWidth="3" className="ks-stream-path" />
            <path d="M0 174 C90 174 155 128 250 78" stroke="#00ffbe" strokeOpacity="0.7" strokeWidth="4.5" className="ks-stream-path" />
            <path d="M0 174 C110 174 170 165 250 156" stroke="#7effea" strokeOpacity="0.88" strokeWidth="6" className="ks-stream-path" />
            <path d="M0 174 C100 174 165 215 250 248" stroke="#00ffbe" strokeOpacity="0.65" strokeWidth="4" className="ks-stream-path" />
            <path d="M0 174 C75 174 140 270 250 326" stroke="#00c8ff" strokeOpacity="0.45" strokeWidth="3" className="ks-stream-path" />
            <circle cx="96" cy="146" r="2.2" fill="#b8fff1" />
            <circle cx="144" cy="182" r="2.6" fill="#00ffbe" />
            <circle cx="186" cy="130" r="2" fill="#ffffff" />
            <circle cx="122" cy="206" r="2.2" fill="#7effea" />
          </svg>
        </div>
        <div className="ks-cutover-divider" />
        <div className="ks-cutover-orb" aria-hidden="true">
          <svg style={{ width: "54%", height: "54%" }} viewBox="0 0 28 28" fill="none">
            <rect x="4" y="6" width="6" height="16" rx="2" fill="currentColor" />
            <path d="M13 14L22 6h4L17 14l9 8h-4l-9-8z" fill="currentColor" />
          </svg>
        </div>
      </div>

      <div className="ks-cutover-pill">
        <span className="ks-cutover-cal">
          <svg style={{ width: "58%", height: "58%" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <line x1="16" y1="3" x2="16" y2="7" />
            <line x1="8" y1="3" x2="8" y2="7" />
            <line x1="3" y1="10" x2="21" y2="10" />
            <polyline points="9 15 11 17 15 13" />
          </svg>
        </span>
        <span className="ks-cutover-pill-text">
          {cutover ? (
            <>
              Starting Kira books on <strong>{cutover}</strong>
            </>
          ) : (
            <>Pick a date after your last close in {srcLabel}.</>
          )}
        </span>
      </div>
    </div>
  );
};

const CATEGORIES_PREVIEW = [
  { name: "RHB Checking", code: "10100", featured: true },
  { name: "Accounts Receivable", code: "12000", featured: false },
  { name: "Prepaid Expenses", code: "13000", featured: false },
  { name: "Liabilities", code: "20000", featured: false },
] as const;

const CoaSourceStage: React.FC<{ chartSource: ChartSource }> = ({ chartSource }) => {
  if (chartSource === "manual") {
    return (
      <div className="ks-coa-manual">
        <div className="ks-cat-backdrop">
          <div className="ks-cat-header">
            <span>Category Manager</span>
            <span className="ks-cat-code">COA</span>
          </div>
          <div className="ks-cat-search">Lookup category...</div>
          {CATEGORIES_PREVIEW.map((row) => (
            <div key={row.code} className="ks-cat-row">
              <span>{row.name}</span>
              <span className="ks-cat-code">{row.code}</span>
            </div>
          ))}
        </div>
        <div className="ks-dropzone">
          <div className="ks-dropzone-inner">
            <div className="ks-dropzone-badge">
              <svg style={{ width: "calc(24 * var(--u))", height: "calc(24 * var(--u))" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <span>CSV</span>
            </div>
            <span className="ks-dropzone-label">Import CSV</span>
          </div>
          <svg className="ks-dropzone-cursor" style={{ width: "calc(28 * var(--u))", height: "calc(28 * var(--u))" }} viewBox="0 0 24 24" fill="currentColor">
            <path d="M5 3l14 9-6.2 1.6L16 20l-2.6 1.2-3.2-6.2L5 19V3z" />
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div className="ks-coa-gifted">
      <div className="ks-bank-card">
        <div className="ks-bank-card-brand">
          <span>RHB</span>
          <span className="ks-bank-chip" />
        </div>
        <div className="ks-bank-card-dots">•••• •••• •••• 4821</div>
      </div>

      <svg className="ks-streams-svg" viewBox="0 0 520 480" fill="none">
        <path
          d="M128 128 C128 210 156 265 215 265"
          stroke="#00ffbe"
          strokeWidth="2.5"
          strokeOpacity="0.85"
          className="ks-stream-path"
        />
        <path
          d="M110 128 C110 240 148 310 215 310"
          stroke="#35d0ff"
          strokeWidth="2"
          strokeOpacity="0.65"
          className="ks-stream-path"
        />
        <path
          d="M144 128 C144 190 170 220 215 220"
          stroke="#00ffbe"
          strokeWidth="2"
          strokeOpacity="0.55"
          className="ks-stream-path"
        />
        <circle cx="152" cy="236" r="3" fill="#00ffbe" />
        <circle cx="182" cy="265" r="2.5" fill="#7effea" />
        <circle cx="148" cy="292" r="2.5" fill="#35d0ff" />
      </svg>

      <div className="ks-cat-modal">
        <div className="ks-cat-header">
          <span>Category Manager</span>
          <span className="ks-cat-code">Auto-tailored</span>
        </div>
        <div className="ks-cat-search">
          <svg style={{ width: "calc(13 * var(--u))", height: "calc(13 * var(--u))" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <circle cx="11" cy="11" r="7" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <span>Lookup category...</span>
        </div>
        {CATEGORIES_PREVIEW.map((row) => (
          <div key={row.code} className={`ks-cat-row ${row.featured ? "featured" : ""}`}>
            <span>{row.name}</span>
            <span className="ks-cat-code">{row.code}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const COA_TABLE_COLS = [
  "Category Name",
  "Category Number",
  "Parent Name",
  "Type",
  "Status",
  "Description",
] as const;

const UploadCoaStage: React.FC = () => (
  <div className="ks-coa-table">
    <div className="ks-coa-table-top">
      <span className="ks-coa-table-title">Category Manager</span>
      <div className="ks-coa-table-pills">
        <span />
        <span />
        <span className="accent" />
      </div>
    </div>
    <div className="ks-coa-cols">
      {COA_TABLE_COLS.map((col) => (
        <span key={col}>{col}</span>
      ))}
    </div>
    {Array.from({ length: 7 }).map((_, rowIdx) => (
      <div key={rowIdx} className="ks-coa-row">
        {[82, 54, 68, 48, 46, 90].map((w, colIdx) => (
          <span
            key={colIdx}
            className="ks-coa-cell-bar"
            style={{
              width: `${w}%`,
              animationDelay: `${(rowIdx * 6 + colIdx) * 45}ms`,
            }}
          />
        ))}
      </div>
    ))}
  </div>
);

const CompanyProfileStage: React.FC<{ company: CompanyForm; client: boolean }> = ({
  company,
  client,
}) => {
  const fullName = [company.first_name, company.last_name].filter(Boolean).join(" ").trim();
  const displayName = client ? company.company_name.trim() || fullName : fullName;
  const displaySub = client ? company.website.trim() : company.company_name.trim();

  return (
    <div className="ks-pc">
      <div className="ks-pc-strip" />
      <div className="ks-pc-head">
        <div className="ks-pc-avatar">
          <svg style={{ width: "44%", height: "44%", color: "#4c4e63" }} viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 12a4.5 4.5 0 1 0-4.5-4.5A4.5 4.5 0 0 0 12 12zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z" />
          </svg>
        </div>
      </div>
      <div className="ks-pc-body">
        <div className="ks-pc-inner">
          <div className="ks-pc-titles">
            <div className="ks-pc-fade-line ks-pc-name">
              <LiveField text={displayName} bg="#00ffbe" skelW={230} skelH={22} />
            </div>
            <div className="ks-pc-fade-line ks-pc-company">
              <LiveField text={displaySub} bg="#4c4e63" skelW={260} skelH={14.15} />
            </div>
          </div>

          <div className="ks-pc-meta">
            <div className="ks-pc-fade-line ks-pc-meta-row">
              <svg className="ks-pc-meta-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 0 0 18M12 3a13.5 13.5 0 0 1 0 18" />
              </svg>
              <span className="ks-pc-meta-val">
                <LiveField
                  text={client ? company.country.trim() : company.website.trim()}
                  bg="#404257"
                  skelW={180}
                  skelH={16}
                />
              </span>
            </div>

            <div className="ks-pc-fade-line ks-pc-meta-row">
              <svg className="ks-pc-meta-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
              <span className="ks-pc-meta-val">
                <LiveField text={company.phone.trim()} bg="#404257" skelW={150} skelH={16} />
              </span>
            </div>

            <div className="ks-pc-fade-line ks-pc-meta-row">
              <svg className="ks-pc-meta-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              <span className="ks-pc-meta-val">
                <LiveField text={company.country.trim()} bg="#404257" skelW={180} skelH={16} />
              </span>
            </div>
          </div>

          <div className="ks-pc-fade-line ks-pc-chips">
            {company.business_types.length > 0 ? (
              company.business_types.map((bt) => (
                <span key={bt} className="ks-pc-chip">
                  {bt}
                </span>
              ))
            ) : (
              <>
                <span
                  className="ks-skel"
                  style={{
                    background: "#4c4e63",
                    width: "calc(100 * var(--u))",
                    height: "calc(21 * var(--u))",
                    borderRadius: "calc(5 * var(--u))",
                  }}
                />
                <span
                  className="ks-skel"
                  style={{
                    background: "#4c4e63",
                    width: "calc(120 * var(--u))",
                    height: "calc(21 * var(--u))",
                    borderRadius: "calc(5 * var(--u))",
                  }}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const FirmProfileStage: React.FC<{ firmName?: string }> = ({ firmName }) => (
  <div className="ks-firm">
    <h3 className="ks-stage-headline">
      Share interactive reports
      <strong>that reflect your brand.</strong>
    </h3>
    <div className="ks-firm-hero">
      <svg className="ks-firm-mountains" viewBox="0 0 544 254" preserveAspectRatio="none">
        <path d="M0 198L136 108L238 176L348 84L452 156L544 102V254H0Z" fill="#171d32" fillOpacity="0.65" />
        <path d="M0 220L178 144L296 196L424 128L544 190V254H0Z" fill="#12172a" fillOpacity="0.82" />
        <circle cx="430" cy="48" r="1.4" fill="#ffffff" fillOpacity="0.65" />
        <circle cx="478" cy="34" r="1.1" fill="#00ffbe" fillOpacity="0.7" />
        <circle cx="386" cy="28" r="1" fill="#ffffff" fillOpacity="0.45" />
      </svg>
      <div className="ks-firm-prepared">
        <span className="ks-firm-badge">
          <svg style={{ width: "54%", height: "54%" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 2L3 7v10l9 5 9-5V7l-9-5z" />
            <polyline points="3 7 12 12 21 7" />
          </svg>
        </span>
        <div>
          <small>Prepared by</small>
          <b key={firmName?.trim() || "default"} className="ks-live-text">
            {firmName?.trim() || "Kira Accounting Partner"}
          </b>
        </div>
      </div>
      <div className="ks-firm-report-label">
        <div className="ks-firm-report-kicker">Monthly Report</div>
        <div className="ks-firm-month">{MONTH_NAME}</div>
      </div>
    </div>
    <div className="ks-firm-summary">
      <h4>Executive Summary</h4>
      <strong>Summary</strong>
      <p>
        You generated <span className="mint">9% (RM 3,844)</span> more Income in {MONTH_NAME}, compared to
        last month with steady operating margins across recurring clients.
      </p>
    </div>
  </div>
);

/** Renders the right-hand Kira-matched onboarding illustration stage for every step. */
export const OnboardStageArt: React.FC<OnboardStageArtProps> = ({
  step,
  software,
  chartSource,
  company,
  client,
  cutover,
  firmName,
}) => {
  const renderScene = () => {
    switch (step) {
      case "firm":
        return <FirmProfileStage firmName={firmName} />;
      case "chosen_software":
        return <ConnectSoftwareStage />;
      case "cutover":
        return <CutoverStage software={software} cutover={cutover} />;
      case "coa_source":
        return <CoaSourceStage chartSource={chartSource} />;
      case "chart_upload":
        return <UploadCoaStage />;
      case "company":
        return <CompanyProfileStage company={company} client={client} />;
      case "invite":
        return <TimelineStage activeIndex={3} client={client} checkTag="Ready" />;
      case "software":
      default:
        return <TimelineStage activeIndex={1} client={client} />;
    }
  };

  return <div className="ks-canvas">{renderScene()}</div>;
};
