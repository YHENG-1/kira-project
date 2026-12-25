import React from "react";
import type { SVGProps } from "react";
import {
  Bank,
  Dataflow04,
  MarkerPin01,
  BookOpen01,
  Building02,
  Calendar,
  CalendarCheck01,
  CodeSnippet02,
  File06,
  File07,
  FileLock03,
  Home02,
  LineChartUp01,
  MessageQuestionCircle,
  Package,
  PresentationChart01,
  Scales02,
  Settings01,
  User01,
  UserPlus01,
} from "@untitled-ui/icons-react";

/**
 * Sidebar and page-title icons from Untitled UI Icons (MIT licence), the open set
 * Kira' sidebar is built on. Where Kira uses one of its own drawings, the
 * closest icon from the open set stands in for it (marked "stand-in" below).
 */
export interface NavIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}
export type NavIcon = React.FC<NavIconProps>;

const sized =
  (Svg: (props: SVGProps<SVGSVGElement>) => React.JSX.Element): NavIcon =>
  ({ size = 18, className }) => (
    <Svg width={size} height={size} className={className} aria-hidden="true" focusable="false" />
  );

export const NavChecklist = sized(CalendarCheck01);
export const NavHome = sized(Home02);
export const NavDashboard = sized(LineChartUp01);
/** Expenses icon: a dollar-transaction receipt (receipt outline with a dollar sign at the lower right). */
export const NavExpenses: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    className={["dollar-transaction-icon", className].filter(Boolean).join(" ")}
    aria-hidden="true"
    focusable="false"
  >
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      fill="none"
      d="m14 22-2-2-2.75 2-2.5-2L4 22V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8v4.7m1 3.5h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H19m0-6v-1m0 7h-2m2 0v1M8 8h8m-8 4h5m-5 4h2"
    />
  </svg>
);
/** Revenue icon (`SvgTagDollar`): price tag with a dollar sign inside. */
export const NavRevenue: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgTagDollar"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      d="M17.5 6.5h.01M14 9h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6V8m0 7h-2m2 0v1m9.757-10.8v4.475c0 .489 0 .733-.055.963a2 2 0 0 1-.24.579c-.123.201-.296.374-.642.721l-7.668 7.669c-1.189 1.188-1.783 1.782-2.468 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108M18 6.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0"
    />
  </svg>
);
export const NavPackage = sized(Package);
/** Kira' Cost of Revenue icon (SvgBagDollar01): a shopping bag with a $. */
export const NavCostOfRevenue: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgBagDollar01"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      d="M16 6a4 4 0 0 0-8 0m6 5h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6v-1m0 7h-2m2 0v1m-8.408-7.648-.6 6.4c-.17 1.82-.256 2.73.046 3.432a3 3 0 0 0 1.32 1.45C5.03 22 5.944 22 7.771 22h8.458c1.828 0 2.742 0 3.413-.366a3 3 0 0 0 1.32-1.45c.302-.702.217-1.612.046-3.432l-.6-6.4c-.144-1.537-.216-2.305-.561-2.886a3 3 0 0 0-1.292-1.176C17.945 6 17.173 6 15.629 6H8.371c-1.543 0-2.315 0-2.925.29a3 3 0 0 0-1.292 1.176c-.346.581-.418 1.35-.562 2.886"
    />
  </svg>
);
export const NavStatements = sized(File06);
export const NavBanks = sized(Bank);
export const NavVendors = sized(Building02);
export const NavCustomers = sized(User01);
/** Bills & Invoices icon (`SvgMoneyMove`): dollar sign with motion lines on the left. */
export const NavBillsInvoices: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgMoneyMove"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth}>
      <path d="M12 14.8c0 1.546 1.343 2.8 3 2.8h3c1.657 0 3-1.254 3-2.8S19.657 12 18 12h-3c-1.657 0-3-1.254-3-2.8s1.343-2.8 3-2.8h3c1.657 0 3 1.254 3 2.8M16.5 5v14M9 18H4.5m3-5.5H3M9 7H5" />
    </g>
  </svg>
);
/** Bills icon (`SvgCreditCardAngle`): tilted credit card. */
export const NavBills: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 26 24"
    data-name="SvgCreditCardAngle"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      d="m20.66 5.268-17.32 10m9.794-1.036-4.33 2.5M2.44 13.709l3.8 6.582c.56.97.84 1.455 1.243 1.716a2 2 0 0 0 1.194.32c.48-.025.964-.305 1.934-.865l11.778-6.8c.97-.56 1.455-.84 1.717-1.243a2 2 0 0 0 .32-1.194c-.026-.48-.306-.964-.866-1.934l-3.8-6.582c-.56-.97-.84-1.455-1.242-1.717a2 2 0 0 0-1.194-.32c-.48.026-.965.306-1.935.866l-11.778 6.8c-.97.56-1.455.84-1.716 1.243a2 2 0 0 0-.32 1.194c.025.479.305.964.865 1.934"
    />
  </svg>
);
/** Invoices icon (`SvgInvoicing`): document outline with a dollar sign at the lower right. */
export const NavInvoices: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgInvoicing"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      d="M20 7v-.2c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C17.72 2 16.88 2 15.2 2H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22h3.7"
    />
    <path
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      d="M15.213 18.5c.312.595.936 1 1.654 1H19a2 2 0 1 0 0-4h-2a2 2 0 1 1 0-4h2.133c.718 0 1.342.406 1.654 1M18 10v1.5m0 8V21M12 11H8m2 4H8m7-8H8"
    />
  </svg>
);
export const NavDiscounts = NavRevenue;
/** Accounting icon (`SvgAccounting01`). */
export const NavAccounting: NavIcon = ({ size = 18, strokeWidth = 1.5, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgAccounting01"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g stroke="currentColor" strokeLinecap="round" strokeWidth={strokeWidth}>
      <path
        strokeLinejoin="round"
        d="M3 7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C5.28 3 6.12 3 7.8 3h8.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C21 5.28 21 6.12 21 7.8v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2z"
      />
      <path d="M3 15.5h18M3 8.5h18M7 7v3M9 14v3M12 7v3M17 7v3M15 14v3" />
    </g>
  </svg>
);
export const NavLedger = sized(BookOpen01);
export const NavReconciliations = sized(Scales02);
/** Kira' Schedules (SvgCalendar). */
export const NavSchedules = sized(Calendar);
/** Categories icon (`SvgTags`): stacked price/category tags. */
export const NavCategories: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 31 30"
    data-name="SvgTags"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth}>
      <path d="M16.257 11h-.01m6.01-2.8v4.475c0 .489 0 .733-.055.963-.049.204-.13.4-.24.579-.123.201-.296.374-.642.72l-7.669 7.669c-1.188 1.188-1.782 1.782-2.467 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108m-6.5 2.8a.5.5 0 1 0 1 0 .5.5 0 0 0-1 0" />
      <path d="M22.237 5.563c1.12 0 1.68 0 2.108.217a2 2 0 0 1 .874.875c.218.427.218.987.218 2.108v4.474c0 .49 0 .734-.055.964a2 2 0 0 1-.24.578c-.123.202-.296.375-.642.72l-6.848 7.107c-1.188 1.188-1.783 1.782-2.467 2.004a3 3 0 0 1-1.855 0c-.685-.222-.33-.11-.83-.61" />
      <path d="M25.392 6.281c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108v4.475c0 .489 0 .734-.055.964q-.075.308-.24.578c-.123.202-.296.375-.642.72l-6.003 6.387c-1.188 1.188-1.783 1.782-2.468 2.005a3 3 0 0 1-1.854 0c-.685-.223-.33-.111-.83-.611" />
    </g>
  </svg>
);
export const NavVault = sized(FileLock03);
/** Connections icon (`SvgElectrical01`): electrical plug. */
export const NavConnections: NavIcon = ({ size = 18, strokeWidth = 2, className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgElectrical01"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth}>
      <path d="m18.027 11.836.766.778c.429.428.442 1.108.031 1.52-.411.41-1.091.397-1.52-.031l-.22-.221-1.171 1.17c-1.616 1.616-4.17 1.861-6.17.632l-4.15 4.15a.306.306 0 0 1-.433-.008l-1.33-1.33a.306.306 0 0 1-.008-.432l4.15-4.15c-1.229-2-.984-4.555.632-6.17l1.17-1.171-.22-.221c-.429-.428-.442-1.108-.03-1.52.41-.41 1.09-.397 1.519.031l2.325 2.325 3.1 3.1-.003.002zM13.074 6.504l4.093-4.093M17.262 10.51l4.092-4.093" />
    </g>
  </svg>
);
export const NavTeam = sized(UserPlus01);
export const NavSettings = sized(Settings01);
export const NavDeveloper = sized(CodeSnippet02);
export const NavHelp = sized(MessageQuestionCircle);

/** Departments: a small hierarchy. Locations: a map pin. Both from the MIT set. */
export const NavDepartments = sized(Dataflow04);
export const NavLocations = sized(MarkerPin01);

/** Kira' Financials group (PresentationChart01) and Custom Reports (SvgFile07, the same drawing as Untitled UI's File07). */
export const NavFinancials = sized(PresentationChart01);
export const NavCustomReports = sized(File07);
