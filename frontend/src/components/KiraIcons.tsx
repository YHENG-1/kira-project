import React from "react";

export interface KiraIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number | string;
}

export const SvgKiraLogo: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 1024 959"
    data-name="SvgKiraLogo"
    width={props.width || 24}
    height={props.height || 24}
    fill={props.fill || "#00c4b8"}
    {...props}
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M911.749 787.136c-12.599 16.041-36.653 17.187-51.543 4.583-16.036-12.603-17.181-36.664-4.582-51.559 58.416-71.037 93.924-160.406 93.924-260.087 1.146-168.427-101.942-312.792-246.264-374.663 0 0-1.145 0-1.145-1.146-18.327-8.02-26.345-29.79-18.327-48.122s29.781-26.352 48.107-18.332C903.732 111.139 1024 281.857 1024 478.927c0 116.868-42.38 224.569-112.251 308.209M571.562 74.474 318.425 73.33h-1.145c-20.618 0-36.654-17.187-36.654-37.81C281.772 16.04 297.808 0 318.425 0h225.647c10.308 0 21.762 0 32.071 1.146 19.472 1.146 34.363 16.04 34.363 35.518v4.583c0 19.478-18.327 35.519-38.944 33.227m177.539 143.22c8.018 6.875 13.745 17.187 14.89 27.498 0 9.166-2.291 18.333-8.018 25.207-12.599 16.041-35.508 18.332-51.543 5.729-43.526-34.373-98.506-53.851-158.068-53.851H123.705c-20.618 0-36.653-17.186-36.653-37.81 0-20.623 17.181-36.664 37.798-36.664h420.367c76.743 0 147.758 26.352 203.884 69.891m-20.618 261.233c0 100.827-82.47 185.613-184.411 184.467H405.477c-20.618 0-36.654-17.186-36.654-37.81V478.927c0-20.624 16.036-36.664 36.654-37.81h1.145c20.617 0 36.653 17.186 36.653 37.81V588.92h100.797c61.852 0 109.959-49.268 109.959-109.993 0-61.871-49.252-109.993-109.959-109.993H36.653C16.036 368.934 0 351.748 0 331.124c0-20.623 17.181-36.664 37.799-36.664h507.418c100.796 0 183.266 83.64 183.266 184.467m-489.092 37.81H125.996c-20.618 0-36.654-17.186-35.508-37.81 0-20.624 17.181-36.664 37.798-35.518h112.251c20.617 0 36.653 17.186 36.653 36.664v1.146c-1.145 20.623-17.181 36.664-37.799 35.518m-197.01 73.329h198.156c20.617 0 36.653 16.04 37.799 36.664v1.146c0 20.623-17.182 36.664-37.799 36.664H41.235c-20.618 0-36.653-17.186-36.653-37.81 1.145-20.624 18.326-36.664 37.798-36.664m81.324 146.657h420.367c143.176 0 257.718-114.576 257.718-257.796 0-29.79-5.727-58.434-14.891-85.932-6.872-19.478 3.437-40.101 22.909-46.976 19.472-6.874 40.089 3.437 46.962 22.915 12.599 34.373 19.472 72.183 19.472 109.993 0 183.322-148.904 331.124-331.025 331.124H122.559c-20.617 0-36.653-17.186-36.653-37.81 1.145-19.478 18.327-35.518 37.799-35.518M319.57 884.526h225.647c71.016 0 137.45-18.332 194.72-49.268 5.727-3.437 11.454-4.583 17.182-4.583 20.617 0 36.653 16.041 37.798 36.664 0 13.749-6.872 26.353-19.472 33.227C707.866 938.376 628.832 959 545.217 959H318.425c-20.617 0-36.653-17.186-36.653-37.81 1.145-20.624 17.181-36.664 37.798-36.664"
    />
  </svg>
);

export const SvgKiraWordmark: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 231 100"
    data-name="SvgKiraWordmark"
    width={props.width || 58}
    height={props.height || 24}
    fill="none"
    {...props}
  >
    <g fill={props.fill || "#32497f"}>
      <path d="M7.909 19.3h22.95c18.626 0 31.073 11.575 31.073 28.935S49.485 77.17 30.859 77.17H7.91zm22.773 51.34c13.418 0 22.334-8.928 22.334-22.405S44.1 25.831 30.682 25.831H16.56v44.807h14.123zM72.858 17.647c3.354 0 5.914 2.48 5.914 5.623 0 3.141-2.56 5.622-5.914 5.622s-6.002-2.398-6.002-5.623 2.56-5.622 6.002-5.622m-4.237 18.27h8.385V77.17h-8.384zM85.5 78.328l8.21-.331c.883 5.869 6.268 9.837 13.681 9.837 8.21 0 13.595-4.961 13.595-13.062v-7.937c-2.471 5.208-8.562 9.093-15.712 9.093-11.83 0-21.185-8.764-21.185-20.667s9.18-20.585 21.185-20.585c7.15 0 13.592 3.72 16.066 9.342v-8.1h7.944v37.615c0 12.896-8.473 20.585-21.891 20.585-12.358 0-21.008-6.367-21.89-15.79zm21.539-8.845c8.122 0 14.475-5.951 14.475-14.218s-6.002-14.138-14.475-14.138-14.563 6.2-14.563 14.138 6.356 14.218 14.563 14.218M142.298 17.647c3.354 0 5.913 2.48 5.913 5.623 0 3.141-2.559 5.622-5.913 5.622s-6.002-2.398-6.002-5.623 2.559-5.622 6.002-5.622m-4.237 18.27h8.385V77.17h-8.385zM162.484 64.44V42.45h-8.473v-6.533h8.473V25.584h8.385v10.333h11.386v6.532h-11.386v21.412c0 7.276 5.207 8.02 10.064 6.367l.177 6.53c-8.562 2.563-18.626.412-18.626-12.319M187.179 64.108l7.767-.25c.529 5.623 5.208 9.177 11.653 9.177 5.208 0 9.71-2.232 9.71-6.53 0-3.224-2.648-5.042-7.856-6.034l-7.502-1.322c-8.562-1.323-12.535-5.623-12.535-11.658 0-8.02 7.15-13.062 16.948-13.062s17.566 5.786 18.006 14.384l-7.501.413c-.354-5.374-4.68-9.177-10.593-9.177-4.942 0-8.916 2.564-8.916 6.696 0 3.059 2.208 4.961 6.179 5.623l7.505 1.322c9.267 1.57 14.3 5.54 14.3 12.069 0 7.937-7.59 12.814-17.743 12.814-11.035 0-18.714-5.623-19.419-14.468z" />
    </g>
  </svg>
);

export const SvgCalendarCheck01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgCalendarCheck01" {...props}>
    <path
      stroke={stroke || "#32497f"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 10H3m13-8v4M8 2v4m1 10 2 2 4.5-4.5M7.8 22h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 19.72 21 18.88 21 17.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 4 17.88 4 16.2 4H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 6.28 3 7.12 3 8.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C5.28 22 6.12 22 7.8 22"
    />
  </svg>
);

export const SvgHome02: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgHome02" {...props}>
    <path
      stroke={stroke || "#32497f"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 21v-7.4c0-.56 0-.84.109-1.054a1 1 0 0 1 .437-.437C9.76 12 10.04 12 10.6 12h2.8c.56 0 .84 0 1.054.109a1 1 0 0 1 .437.437C15 12.76 15 13.04 15 13.6V21M11.018 2.764 4.235 8.039c-.453.353-.68.53-.843.75a2 2 0 0 0-.318.65C3 9.704 3 9.991 3 10.565V17.8c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 21 5.08 21 6.2 21h11.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C21 19.48 21 18.92 21 17.8v-7.235c0-.574 0-.861-.074-1.126a2 2 0 0 0-.318-.65c-.163-.22-.39-.397-.843-.75l-6.783-5.275c-.351-.273-.527-.41-.72-.462a1 1 0 0 0-.523 0c-.194.052-.37.189-.721.462"
    />
  </svg>
);

export const SvgLineChartUp01: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgLineChartUp01" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 21H4.6c-.56 0-.84 0-1.054-.109a1 1 0 0 1-.437-.437C3 20.24 3 19.96 3 19.4V3m17 5-3.919 4.183c-.148.158-.223.237-.312.278a.5.5 0 0 1-.253.044c-.098-.01-.195-.06-.387-.16l-3.258-1.69c-.193-.1-.289-.15-.387-.16a.5.5 0 0 0-.253.044c-.09.04-.164.12-.312.278L7 15"
    />
  </svg>
);

export const SvgDollarTransaction: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgDollarTransaction" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m14 22-2-2-2.75 2-2.5-2L4 22V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8v4.7m1 3.5h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H19m0-6v-1m0 7h-2m2 0v1M8 8h8m-8 4h5m-5 4h2"
    />
  </svg>
);

export const SvgTagDollar: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgTagDollar" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17.5 6.5h.01M14 9h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6V8m0 7h-2m2 0v1m9.757-10.8v4.475c0 .489 0 .733-.055.963a2 2 0 0 1-.24.579c-.123.201-.296.374-.642.72l-7.668 7.669c-1.189 1.188-1.783 1.782-2.468 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108M18 6.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0"
    />
  </svg>
);

export const SvgBagDollar01: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgBagDollar01" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M16 6a4 4 0 0 0-8 0m6 5h-2m0 0h-.5a1.5 1.5 0 0 0 0 3h1a1.5 1.5 0 0 1 0 3H12m0-6v-1m0 7h-2m2 0v1m-8.408-7.648-.6 6.4c-.17 1.82-.256 2.73.046 3.432a3 3 0 0 0 1.32 1.45C5.03 22 5.944 22 7.771 22h8.458c1.828 0 2.742 0 3.413-.366a3 3 0 0 0 1.32-1.45c.302-.702.217-1.612.046-3.432l-.6-6.4c-.144-1.537-.216-2.305-.561-2.886a3 3 0 0 0-1.292-1.176C17.945 6 17.173 6 15.629 6H8.371c-1.543 0-2.315 0-2.925.29a3 3 0 0 0-1.292 1.176c-.346.581-.418 1.35-.562 2.886"
    />
  </svg>
);

export const SvgPresentationChart02: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgPresentationChart02" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 16v5m6 0-3.951-3.293c-.73-.607-1.094-.91-1.5-1.027a2 2 0 0 0-1.098 0c-.406.116-.77.42-1.5 1.027L6 21m2-10v1m4-3v3m4-5v5m6-9H2m1 0h18v8.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 16 17.88 16 16.2 16H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 13.72 3 12.88 3 11.2z"
    />
  </svg>
);

export const SvgFile06: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgFile06" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M14 2.27V6.4c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437c.214.11.494.11 1.054.11h4.13M16 13H8m8 4H8m2-8H8m6-7H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22h6.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C20 19.72 20 18.88 20 17.2V8z"
    />
  </svg>
);

export const SvgPieChart03: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgPieChart03" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 2a10 10 0 0 1 10 10M12 2v10m0-10C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10M12 2c5.523 0 10 4.477 10 10m0 0H12m10 0a10 10 0 0 1-4.122 8.09L12 12"
    />
  </svg>
);

export const SvgFile07: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgFile07"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M14 2.27V6.4c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437c.214.11.494.11 1.054.11h4.13M8 15v3m8-5v5m-4-7.5V18m8-8.012V17.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C17.72 22 16.88 22 15.2 22H8.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C4 19.72 4 18.88 4 17.2V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h3.212c.733 0 1.1 0 1.446.083.306.073.598.195.867.36.303.185.562.444 1.08.963l3.19 3.188c.518.519.777.778.963 1.081a3 3 0 0 1 .36.867c.082.346.082.712.082 1.446"
    />
  </svg>
);

export const SvgBank: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgBank" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M5 9v8m4.5-8v8m5-8v8M19 9v8M3 18.6v.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 21 4.04 21 4.6 21h14.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 20.24 21 19.96 21 19.4v-.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C20.24 17 19.96 17 19.4 17H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 17.76 3 18.04 3 18.6m8.653-15.523-7.4 1.645c-.447.099-.67.149-.838.269a1 1 0 0 0-.334.417C3 5.597 3 5.826 3 6.283V7.4c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 9 4.04 9 4.6 9h14.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 8.24 21 7.96 21 7.4V6.283c0-.457 0-.686-.081-.875a1 1 0 0 0-.334-.417c-.167-.12-.39-.17-.838-.27l-7.4-1.644a2 2 0 0 0-.26-.049 1 1 0 0 0-.174 0c-.066.006-.13.02-.26.05"
    />
  </svg>
);

export const SvgBuilding02: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgBuilding02" {...props}>
    <path
      stroke={stroke || "#32497f"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15 21v-5.4c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C14.24 14 13.96 14 13.4 14h-2.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C9 14.76 9 15.04 9 15.6V21M3 7a3 3 0 0 0 6 0 3 3 0 1 0 6 0 3 3 0 1 0 6 0M6.2 21h11.6c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C21 19.48 21 18.92 21 17.8V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C19.48 3 18.92 3 17.8 3H6.2c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C3 4.52 3 5.08 3 6.2v11.6c0 1.12 0 1.68.218 2.108a2 2 0 0 0 .874.874C4.52 21 5.08 21 6.2 21"
    />
  </svg>
);

export const SvgUser01: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgUser01" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 21c0-1.396 0-2.093-.172-2.661a4 4 0 0 0-2.667-2.667c-.568-.172-1.265-.172-2.661-.172h-5c-1.396 0-2.093 0-2.661.172a4 4 0 0 0-2.667 2.667C4 18.907 4 19.604 4 21M16.5 7.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0"
    />
  </svg>
);

export const SvgMoneyMove: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgMoneyMove"
    {...props}
  >
    <g
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 14.8c0 1.546 1.343 2.8 3 2.8h3c1.657 0 3-1.254 3-2.8S19.657 12 18 12h-3c-1.657 0-3-1.254-3-2.8s1.343-2.8 3-2.8h3c1.657 0 3 1.254 3 2.8M16.5 5v14M9 18H4.5m3-5.5H3M9 7H5" />
    </g>
  </svg>
);

export const SvgCreditCardAngle: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 18}
    height={size ?? height ?? 18}
    fill="none"
    viewBox="0 0 26 24"
    data-name="SvgCreditCardAngle"
    {...props}
  >
    <path
      stroke={stroke || "#32497f"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m20.66 5.268-17.32 10m9.794-1.036-4.33 2.5M2.44 13.709l3.8 6.582c.56.97.84 1.455 1.243 1.716a2 2 0 0 0 1.194.32c.48-.025.964-.305 1.934-.865l11.778-6.8c.97-.56 1.455-.84 1.717-1.243a2 2 0 0 0 .32-1.194c-.026-.48-.306-.964-.866-1.934l-3.8-6.582c-.56-.97-.84-1.455-1.242-1.717a2 2 0 0 0-1.194-.32c-.48.026-.965.306-1.935.866l-11.778 6.8c-.97.56-1.455.84-1.716 1.243a2 2 0 0 0-.32 1.194c.025.479.305.964.865 1.934"
    />
  </svg>
);

export const SvgInvoicing: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 18}
    height={size ?? height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgInvoicing"
    {...props}
  >
    <path
      stroke={stroke || "#32497f"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 7v-.2c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C17.72 2 16.88 2 15.2 2H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22h3.7"
    />
    <path
      stroke={stroke || "#32497f"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15.213 18.5c.312.595.936 1 1.654 1H19a2 2 0 1 0 0-4h-2a2 2 0 1 1 0-4h2.133c.718 0 1.342.406 1.654 1M18 10v1.5m0 8V21M12 11H8m2 4H8m7-8H8"
    />
  </svg>
);

export const SvgAccounting01: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgAccounting01" {...props}>
    <g stroke={props.stroke || "#32497f"} strokeWidth={props.strokeWidth || 1.7} strokeLinecap="round">
      <path
        strokeLinejoin="round"
        d="M3 7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C5.28 3 6.12 3 7.8 3h8.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C21 5.28 21 6.12 21 7.8v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2z"
      />
      <path d="M3 15.5h18M3 8.5h18M7 7v3M9 14v3M12 7v3M17 7v3M15 14v3" />
    </g>
  </svg>
);

export const SvgBookOpen01: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgBookOpen01"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m12 21-.1-.15c-.695-1.042-1.042-1.563-1.5-1.94a4 4 0 0 0-1.378-.737C8.453 18 7.827 18 6.575 18H5.2c-1.12 0-1.68 0-2.108-.218a2 2 0 0 1-.874-.874C2 16.48 2 15.92 2 14.8V6.2c0-1.12 0-1.68.218-2.108a2 2 0 0 1 .874-.874C3.52 3 4.08 3 5.2 3h.4c2.24 0 3.36 0 4.216.436a4 4 0 0 1 1.748 1.748C12 6.04 12 7.16 12 9.4M12 21V9.4M12 21l.1-.15c.695-1.042 1.042-1.563 1.5-1.94a4 4 0 0 1 1.378-.737C15.547 18 16.173 18 17.425 18H18.8c1.12 0 1.68 0 2.108-.218a2 2 0 0 0 .874-.874C22 16.48 22 15.92 22 14.8V6.2c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C20.48 3 19.92 3 18.8 3h-.4c-2.24 0-3.36 0-4.216.436a4 4 0 0 0-1.748 1.748C12 6.04 12 7.16 12 9.4"
    />
  </svg>
);

export const SvgScales02: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgScales02"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M2.5 13h6m7 0h6M12 7v14m0-14a2.5 2.5 0 0 0 2.5-2.5M12 7a2.5 2.5 0 0 1-2.5-2.5M4 21h16M4 4.5h5.5m0 0a2.5 2.5 0 0 1 5 0m0 0H20M8.88 14.336C8.48 15.871 7.12 17 5.5 17s-2.98-1.13-3.38-2.664c-.033-.125-.05-.188-.05-.438a3 3 0 0 1 .105-.653c.08-.237.167-.371.34-.64L5.5 8l2.986 4.606c.173.268.26.402.34.639.05.145.107.5.106.653-.002.25-.018.313-.051.438m13 0C21.48 15.871 20.12 17 18.5 17s-2.98-1.13-3.38-2.664c-.033-.125-.05-.188-.05-.438-.002-.154.055-.508.105-.653.08-.237.167-.371.34-.64L18.5 8l2.986 4.606c.173.268.26.402.34.639.05.145.107.5.106.653-.002.25-.018.313-.051.438"
    />
  </svg>
);

export const SvgTags: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 31 30" data-name="SvgTags" {...props}>
    <g
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16.257 11h-.01m6.01-2.8v4.475c0 .489 0 .733-.055.963-.049.204-.13.4-.24.579-.123.201-.296.374-.642.72l-7.669 7.669c-1.188 1.188-1.782 1.782-2.467 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108m-6.5 2.8a.5.5 0 1 0 1 0 .5.5 0 0 0-1 0" />
      <path d="M22.237 5.563c1.12 0 1.68 0 2.108.217a2 2 0 0 1 .874.875c.218.427.218.987.218 2.108v4.474c0 .49 0 .734-.055.964a2 2 0 0 1-.24.578c-.123.202-.296.375-.642.72l-6.848 7.107c-1.188 1.188-1.783 1.782-2.467 2.004a3 3 0 0 1-1.855 0c-.685-.222-.33-.11-.83-.61" />
      <path d="M25.392 6.281c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108v4.475c0 .489 0 .734-.055.964q-.075.308-.24.578c-.123.202-.296.375-.642.72l-6.003 6.387c-1.188 1.188-1.783 1.782-2.468 2.005a3 3 0 0 1-1.854 0c-.685-.223-.33-.111-.83-.611" />
    </g>
  </svg>
);

export const SvgDataflow04: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgDataflow04" {...props}>
    <path
      stroke={stroke || "#32497f"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 18v-.2c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 13 7.12 13 8.8 13h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 15.28 20 16.12 20 17.8v.2M4 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4m16 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4m-8 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4m0 0V8M6 8h12c.932 0 1.398 0 1.765-.152a2 2 0 0 0 1.083-1.083C21 6.398 21 5.932 21 5s0-1.398-.152-1.765a2 2 0 0 0-1.083-1.083C19.398 2 18.932 2 18 2H6c-.932 0-1.398 0-1.765.152a2 2 0 0 0-1.083 1.083C3 3.602 3 4.068 3 5s0 1.398.152 1.765a2 2 0 0 0 1.083 1.083C4.602 8 5.068 8 6 8"
    />
  </svg>
);

export const SvgGrid01: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgGrid01" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M8.4 3H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 3.76 3 4.04 3 4.6v3.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 10 4.04 10 4.6 10h3.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C10 9.24 10 8.96 10 8.4V4.6c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C9.24 3 8.96 3 8.4 3M19.4 3h-3.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C14 3.76 14 4.04 14 4.6v3.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C14.76 10 15.04 10 15.6 10h3.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 9.24 21 8.96 21 8.4V4.6c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C20.24 3 19.96 3 19.4 3M19.4 14h-3.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C14 14.76 14 15.04 14 15.6v3.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C14.76 21 15.04 21 15.6 21h3.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C21 20.24 21 19.96 21 19.4v-3.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C20.24 14 19.96 14 19.4 14M8.4 14H4.6c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C3 14.76 3 15.04 3 15.6v3.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C3.76 21 4.04 21 4.6 21h3.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437C10 20.24 10 19.96 10 19.4v-3.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C9.24 14 8.96 14 8.4 14"
    />
  </svg>
);

export const SvgFileLock03: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgFileLock03" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M14 2H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22h6.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C20 19.72 20 18.88 20 17.2V8m-6-6 6 6m-6-6v6h6m-6.25 6v-1.75a1.75 1.75 0 1 0-3.5 0V14m-.15 4h3.8c.56 0 .84 0 1.054-.109a1 1 0 0 0 .437-.437c.109-.214.109-.494.109-1.054v-.8c0-.56 0-.84-.109-1.054a1 1 0 0 0-.437-.437C14.74 14 14.46 14 13.9 14h-3.8c-.56 0-.84 0-1.054.109a1 1 0 0 0-.437.437C8.5 14.76 8.5 15.04 8.5 15.6v.8c0 .56 0 .84.109 1.054a1 1 0 0 0 .437.437C9.26 18 9.54 18 10.1 18"
    />
  </svg>
);

export const SvgDotpoints01: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgDotpoints01" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 12H9m12-6H9m12 12H9m-4-6a1 1 0 1 1-2 0 1 1 0 0 1 2 0m0-6a1 1 0 1 1-2 0 1 1 0 0 1 2 0m0 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0"
    />
  </svg>
);

export const SvgElectrical01: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgElectrical01"
    {...props}
  >
    <g
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m18.027 11.836.766.778c.429.428.442 1.108.031 1.52-.411.41-1.091.397-1.52-.031l-.22-.221-1.171 1.17c-1.616 1.616-4.17 1.861-6.17.632l-4.15 4.15a.306.306 0 0 1-.433-.008l-1.33-1.33a.306.306 0 0 1-.008-.432l4.15-4.15c-1.229-2-.984-4.555.632-6.17l1.17-1.171-.22-.221c-.429-.428-.442-1.108-.03-1.52.41-.41 1.09-.397 1.519.031l2.325 2.325 3.1 3.1-.003.002zM13.074 6.504l4.093-4.093M17.262 10.51l4.092-4.093" />
    </g>
  </svg>
);

export const SvgRefreshCcw02: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgRefreshCcw02" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M2 10s.121-.85 3.636-4.364A9 9 0 0 1 20.776 10M2 10V4m0 6h6m14 4s-.121.85-3.636 4.364A9 9 0 0 1 3.224 14M22 14v6m0-6h-6"
    />
  </svg>
);

export const SvgUserPlus01: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgUserPlus01" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 15.5H7.5c-1.396 0-2.093 0-2.661.172a4 4 0 0 0-2.667 2.667C2 18.907 2 19.604 2 21m17 0v-6m-3 3h6M14.5 7.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0"
    />
  </svg>
);

export const SvgSettings01: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgSettings01"
    {...props}
  >
    <g
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6" />
      <path d="M18.727 14.727a1.5 1.5 0 0 0 .3 1.655l.055.054a1.816 1.816 0 0 1 0 2.573 1.82 1.82 0 0 1-2.573 0l-.055-.054a1.5 1.5 0 0 0-1.654-.3 1.5 1.5 0 0 0-.91 1.372v.155a1.818 1.818 0 1 1-3.636 0V20.1a1.5 1.5 0 0 0-.981-1.373 1.5 1.5 0 0 0-1.655.3l-.054.055a1.818 1.818 0 0 1-3.106-1.287 1.82 1.82 0 0 1 .533-1.286l.054-.055a1.5 1.5 0 0 0 .3-1.654 1.5 1.5 0 0 0-1.372-.91h-.155a1.818 1.818 0 1 1 0-3.636H3.9a1.5 1.5 0 0 0 1.373-.981 1.5 1.5 0 0 0-.3-1.655l-.055-.054A1.818 1.818 0 1 1 7.491 4.99l.054.054a1.5 1.5 0 0 0 1.655.3h.073a1.5 1.5 0 0 0 .909-1.372v-.155a1.818 1.818 0 0 1 3.636 0V3.9a1.5 1.5 0 0 0 .91 1.373 1.5 1.5 0 0 0 1.654-.3l.054-.055a1.817 1.817 0 0 1 2.573 0 1.82 1.82 0 0 1 0 2.573l-.054.054a1.5 1.5 0 0 0-.3 1.655v.073a1.5 1.5 0 0 0 1.372.909h.155a1.818 1.818 0 0 1 0 3.636H20.1a1.5 1.5 0 0 0-1.373.91" />
    </g>
  </svg>
);

export const SvgMessageTextSquare02: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgMessageTextSquare02"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M7 8.5h5M7 12h8m-8 6v2.336c0 .532 0 .799.11.936a.5.5 0 0 0 .39.188c.176 0 .384-.167.8-.5l2.385-1.908c.487-.39.731-.585 1.002-.724q.363-.184.762-.267c.299-.061.61-.061 1.235-.061H16.2c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C21 15.72 21 14.88 21 13.2V7.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C18.72 3 17.88 3 16.2 3H7.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C3 5.28 3 6.12 3 7.8V14c0 .93 0 1.395.102 1.777a3 3 0 0 0 2.122 2.12C5.605 18 6.07 18 7 18"
    />
  </svg>
);

export const SvgShieldLock: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgShieldLock"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9.5 11A1.5 1.5 0 0 0 8 12.5v2A1.5 1.5 0 0 0 9.5 16h5a1.5 1.5 0 0 0 1.5-1.5v-2a1.5 1.5 0 0 0-1.5-1.5m-5 0V9.5a2.5 2.5 0 0 1 5 0V11m-5 0h5m-3.03 10.669-2.3-1.438A11 11 0 0 1 4 10.903V6.386a2 2 0 0 1 1.298-1.873l6.175-2.315a1.5 1.5 0 0 1 1.054 0l6.175 2.315A2 2 0 0 1 20 6.386v4.517a11 11 0 0 1-5.17 9.328l-2.3 1.438a1 1 0 0 1-1.06 0z"
    />
  </svg>
);

export const SvgBookEdit: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgBookEdit"
    {...props}
  >
    <g
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m10.333 20-.083-.125c-.579-.868-.868-1.302-1.25-1.617a3.3 3.3 0 0 0-1.149-.614c-.473-.144-.995-.144-2.039-.144H4.667c-.934 0-1.4 0-1.757-.182a1.67 1.67 0 0 1-.728-.728C2 16.234 2 15.767 2 14.833V7.667c0-.934 0-1.4.182-1.757.16-.314.414-.569.728-.728C3.267 5 3.733 5 4.667 5H5c1.867 0 2.8 0 3.513.363.628.32 1.137.83 1.457 1.457.363.713.363 1.646.363 3.513m0 9.667v-9.667m0 9.667.084-.125c.579-.868.868-1.302 1.25-1.617a3.3 3.3 0 0 1 1.148-.614c.474-.144.996-.144 2.04-.144H16c.933 0 1.4 0 1.757-.182.313-.16.568-.414.728-.728.182-.356.182-.157.182-1.09m-8.334-5.167c0-1.867 0-2.8.364-3.513.32-.627.83-1.137 1.456-1.457C12.866 5 13.8 5 15.667 5H16c.85 0 1.314 0 1.659.137l.016.007.04.017.14.065c.134.062.372.179.478.274M15.097 12.548c.019-.172.028-.258.054-.339a.8.8 0 0 1 .098-.202c.046-.07.107-.132.23-.254l5.503-5.503a1.179 1.179 0 0 1 1.666 1.667l-5.502 5.502c-.123.123-.184.184-.255.23a.8.8 0 0 1-.202.098c-.08.026-.167.035-.339.055l-1.41.156z" />
    </g>
  </svg>
);

export const SvgGlasses02: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgGlasses02"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M10 14.535a4.01 4.01 0 0 1 4 0M2 15l.701-7.015c.027-.266.04-.399.06-.513A3 3 0 0 1 5.485 5.01C5.599 5 5.733 5 6 5m16 10-.701-7.015c-.027-.266-.04-.399-.06-.513a3 3 0 0 0-2.723-2.463C18.402 5 18.268 5 18 5m-9.172 7.172a4 4 0 1 1-5.656 5.656 4 4 0 0 1 5.656-5.656m12 0a4 4 0 1 1-5.656 5.656 4 4 0 0 1 5.656-5.656"
    />
  </svg>
);

export const SvgCalendar: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 18}
    height={props.size ?? props.height ?? 18}
    fill="none"
    viewBox="0 0 23 24"
    data-name="SvgCalendar"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20.125 10H2.875m12.458-8v4M7.667 2v4m-.192 16h8.05c1.61 0 2.415 0 3.03-.327a2.94 2.94 0 0 0 1.257-1.311c.313-.642.313-1.482.313-3.162V8.8c0-1.68 0-2.52-.313-3.162a2.94 2.94 0 0 0-1.257-1.311C17.94 4 17.135 4 15.525 4h-8.05c-1.61 0-2.415 0-3.03.327a2.94 2.94 0 0 0-1.257 1.311c-.313.642-.313 1.482-.313 3.162v8.4c0 1.68 0 2.52.313 3.162a2.94 2.94 0 0 0 1.257 1.311C5.06 22 5.865 22 7.475 22"
    />
  </svg>
);

export const SvgCheck: React.FC<KiraIconProps> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={props.size ?? props.width ?? 14}
    height={props.size ?? props.height ?? 14}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgCheck"
    {...props}
  >
    <path
      stroke={props.stroke || "currentColor"}
      strokeWidth={props.strokeWidth || 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 6 9 17l-5-5"
    />
  </svg>
);

export const SvgCodeSnippet02: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgCodeSnippet02" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m17 17 5-5-5-5M7 7l-5 5 5 5m7-14-4 18"
    />
  </svg>
);

export const SvgMessageQuestionCircle: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={18} height={18} fill="none" viewBox="0 0 24 24" data-name="SvgMessageQuestionCircle" {...props}>
    <path
      stroke={props.stroke || "#32497f"}
      strokeWidth={props.strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M10.5 9.002a2.248 2.248 0 0 1 4.369.75C14.869 11.25 12.62 12 12.62 12m.03 3h.01m-.16 5a8.5 8.5 0 1 0-8.057-5.783c.108.32.162.481.172.604a.9.9 0 0 1-.028.326c-.03.12-.098.245-.232.494l-1.636 3.027c-.233.432-.35.648-.324.815a.5.5 0 0 0 .234.35c.144.087.388.062.876.011l5.121-.529c.155-.016.233-.024.303-.021s.12.009.187.025c.069.015.155.049.329.116A8.5 8.5 0 0 0 12.5 20"
    />
  </svg>
);

export const SvgChevronDownSolid: React.FC<KiraIconProps> = ({ size, width, height, fill, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 16} height={size ?? height ?? 16} fill="none" viewBox="0 0 24 24" data-name="SvgChevronDownSolid" {...props}>
    <path
      fill={fill || "#32497f"}
      fillRule="evenodd"
      clipRule="evenodd"
      d="m17.447 10.484-.014.013-4.165 3.908c-.12.113-.232.218-.336.298a1.3 1.3 0 0 1-.478.24c-.29.076-.617.076-.908 0a1.3 1.3 0 0 1-.478-.24 5 5 0 0 1-.336-.298l-4.18-3.92a6 6 0 0 1-.37-.369c-.092-.105-.196-.25-.18-.42.02-.216.191-.415.467-.546.216-.102.467-.128.658-.14.191-.01.43-.01.695-.01h8.356c.265 0 .504 0 .695.01.191.012.442.038.658.14.276.13.447.33.467.547.016.169-.088.314-.18.42s-.223.229-.37.367"
    />
  </svg>
);

export const SvgReceiptQuestion: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 18}
    height={size ?? height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgReceiptQuestion"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M10 9.502c.178-.5.528-.923.99-1.192a2.28 2.28 0 0 1 2.88.49c.345.407.534.92.533 1.452 0 1.499-2.266 2.248-2.266 2.248m.03 3h.01M4 7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 3 7.12 3 8.8 3h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 5.28 20 6.12 20 7.8V21l-2.75-2-2.5 2L12 19l-2.75 2-2.5-2L4 21z"
    />
  </svg>
);

export const SvgTag01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 18}
    height={size ?? height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgTag01"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15.757 8h-.01m6.01-2.8v4.475c0 .489 0 .733-.055.963a2 2 0 0 1-.24.579c-.123.201-.296.374-.642.72l-7.669 7.669c-1.188 1.188-1.782 1.782-2.467 2.004a3 3 0 0 1-1.854 0c-.685-.222-1.279-.816-2.467-2.004l-2.212-2.212c-1.188-1.188-1.782-1.782-2.004-2.467a3 3 0 0 1 0-1.854c.222-.685.816-1.28 2.004-2.467l7.67-7.669c.345-.346.518-.519.72-.642q.27-.165.578-.24c.23-.055.475-.055.964-.055h4.474c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874c.218.428.218.988.218 2.108m-6.5 2.8a.5.5 0 1 0 1 0 .5.5 0 0 0-1 0"
    />
  </svg>
);

export const SvgMarkerPin01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 18}
    height={size ?? height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgMarkerPin01"
    {...props}
  >
    <g
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6" />
      <path d="M12 22c4-4 8-7.582 8-12a8 8 0 1 0-16 0c0 4.418 4 8 8 12" />
    </g>
  </svg>
);

export const SvgMap01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 16}
    height={size ?? height ?? 16}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgMap01"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m9 18-7 4V6l7-4m0 16 7 4m-7-4V2m7 20 6-4V2l-6 4m0 16V6m0 0L9 2"
    />
  </svg>
);

export const SvgStars01Solid: React.FC<KiraIconProps> = ({ size, width, height, fill, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 22}
    height={size ?? height ?? 22}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgStars01Solid"
    {...props}
  >
    <g fill={fill || "#32497f"}>
      <path d="M15.933 1.641a1 1 0 0 0-1.866 0l-1.179 3.064c-.3.781-.395 1.007-.524 1.188a2 2 0 0 1-.47.471c-.182.13-.407.224-1.189.524L7.641 8.067a1 1 0 0 0 0 1.866l3.064 1.179c.782.3 1.007.395 1.188.524.182.13.342.289.471.47.13.182.224.408.524 1.189l1.179 3.064a1 1 0 0 0 1.866 0l1.179-3.064c.3-.781.395-1.007.524-1.188q.197-.274.47-.471c.182-.13.407-.224 1.189-.524l3.064-1.179a1 1 0 0 0 0-1.866l-3.064-1.179c-.781-.3-1.007-.395-1.188-.524a2 2 0 0 1-.471-.47c-.13-.182-.224-.408-.524-1.189zM7.394 12.553a1 1 0 0 0-1.788 0l-.785 1.569c-.282.565-.368.727-.473.863a2 2 0 0 1-.363.363c-.136.104-.298.19-.863.473l-1.57.785a1 1 0 0 0 0 1.788l1.57.785c.565.282.727.369.863.473q.205.158.363.363c.105.136.19.298.473.863l.785 1.57a1 1 0 0 0 1.788 0l.785-1.57c.282-.565.368-.727.473-.863q.158-.205.363-.363c.136-.104.298-.19.863-.473l1.57-.785a1 1 0 0 0 0-1.788l-1.57-.785c-.565-.282-.727-.369-.863-.473a2 2 0 0 1-.363-.363c-.105-.136-.19-.298-.473-.863z" />
    </g>
  </svg>
);

export const SvgBookRead: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 16}
    height={size ?? height ?? 16}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgBookRead"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m10.333 20-.083-.125c-.579-.868-.868-1.302-1.25-1.617a3.3 3.3 0 0 0-1.149-.614c-.473-.144-.995-.144-2.039-.144H4.667c-.934 0-1.4 0-1.757-.182a1.67 1.67 0 0 1-.728-.728C2 16.234 2 15.767 2 14.833V7.667c0-.934 0-1.4.182-1.757.16-.314.414-.569.728-.728C3.267 5 3.733 5 4.667 5H5c1.867 0 2.8 0 3.513.363.628.32 1.137.83 1.457 1.457.363.713.363 1.646.363 3.513m0 9.667v-9.667m0 9.667.084-.125c.579-.868.868-1.302 1.25-1.617a3.3 3.3 0 0 1 1.148-.614c.474-.144.996-.144 2.04-.144H16c.933 0 1.4 0 1.757-.182.313-.16.568-.414.728-.728m-8.152-6.257c0-1.867 0-2.8.364-3.513.32-.627.83-1.137 1.456-1.457C12.866 5 13.8 5 15.667 5H16c.933 0 1.4 0 1.757.182 0 0 .424.181.576.318M22 15l-1.5-1.5m1-2.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0"
    />
  </svg>
);

export const SvgAlertTriangle: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 18}
    height={size ?? height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgAlertTriangle"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 9v4m0 4h.01M10.615 3.892 2.39 18.098c-.456.788-.684 1.182-.65 1.506a1 1 0 0 0 .406.705c.263.191.718.191 1.629.191h16.45c.91 0 1.365 0 1.628-.191a1 1 0 0 0 .407-.705c.034-.324-.194-.718-.65-1.506L13.383 3.892c-.454-.785-.681-1.178-.978-1.31a1 1 0 0 0-.812 0c-.297.132-.524.525-.979 1.31"
    />
  </svg>
);

export const SvgSearchSm: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 16}
    height={size ?? height ?? 16}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgSearchSm"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m21 21-6-6m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0"
    />
  </svg>
);

export const SvgArrowNarrowLeft: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 16}
    height={size ?? height ?? 16}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgArrowNarrowLeft"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 12H4m0 0 6 6m-6-6 6-6"
    />
  </svg>
);

export const SvgChevronDown: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 16}
    height={size ?? height ?? 16}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgChevronDown"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m6 9 6 6 6-6"
    />
  </svg>
);

export const SvgPlus: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 20}
    height={size ?? height ?? 20}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgPlus"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 5v14m-7-7h14"
    />
  </svg>
);

export const SvgXClose: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 20}
    height={size ?? height ?? 20}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgXClose"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M18 6 6 18M6 6l12 12"
    />
  </svg>
);

export const SvgChevronLeft: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 16}
    height={size ?? height ?? 16}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgChevronLeft"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m15 18-6-6 6-6"
    />
  </svg>
);

export const SvgChevronRight: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 16}
    height={size ?? height ?? 16}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgChevronRight"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m9 18 6-6-6-6"
    />
  </svg>
);

export const SvgAddTransaction: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 22}
    height={size ?? height ?? 22}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgAddTransaction"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m14 22-2-2-2.75 2-2.5-2L4 22V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C6.28 2 7.12 2 8.8 2h6.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C20 4.28 20 5.12 20 6.8v4.7M8 8h8M8 12h5M8 16h2M18 15.083v5.834M15.083 18h5.834"
    />
  </svg>
);

export const SvgBarChartSquarePlus: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 22}
    height={size ?? height ?? 22}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgBarChartSquarePlus"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 3h4.2c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C21 5.28 21 6.12 21 7.8v8.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2V12m5 1v4m8-6v6M12 7v10M5 8V2M2 5h6"
    />
  </svg>
);

export const SvgUpload01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 22}
    height={size ?? height ?? 22}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgUpload01"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 15v1.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 21 17.88 21 16.2 21H7.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C3 18.72 3 17.88 3 16.2V15m14-7-5-5m0 0L7 8m5-5v12"
    />
  </svg>
);

export const SvgStars01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size ?? width ?? 18}
    height={size ?? height ?? 18}
    fill="none"
    viewBox="0 0 24 24"
    data-name="SvgStars01"
    {...props}
  >
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.35}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m6.5 13 .784 1.569c.266.53.399.796.576 1.026a3 3 0 0 0 .545.545c.23.177.495.31 1.026.576L11 17.5l-1.569.785c-.53.265-.796.398-1.026.575a3 3 0 0 0-.545.545c-.177.23-.31.495-.576 1.026L6.5 22l-.784-1.569c-.266-.53-.399-.796-.576-1.026a3 3 0 0 0-.545-.545c-.23-.177-.495-.31-1.026-.575L2 17.5l1.569-.784c.53-.266.796-.399 1.026-.576a3 3 0 0 0 .545-.545c.177-.23.31-.495.576-1.026zM15 2l1.179 3.064c.282.734.423 1.1.642 1.409a3 3 0 0 0 .706.706c.309.22.675.36 1.409.642L22 9l-3.064 1.179c-.734.282-1.1.423-1.409.642a3 3 0 0 0-.706.706c-.22.309-.36.675-.642 1.409L15 16l-1.179-3.064c-.282-.734-.423-1.1-.642-1.409a3 3 0 0 0-.706-.706c-.309-.22-.675-.36-1.409-.642L8 9l3.064-1.179c.734-.282 1.1-.423 1.409-.642a3 3 0 0 0 .706-.706c.22-.309.36-.675.642-1.409z"
    />
  </svg>
);

export const SvgStarsGradient: React.FC<KiraIconProps> = ({ size, width, height, ...props }) => {
  const gradId = React.useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size ?? width ?? 18}
      height={size ?? height ?? 18}
      fill="none"
      viewBox="0 0 24 24"
      data-name="SvgStars01Solid"
      {...props}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="50%" x2="100%" y2="50%" gradientUnits="userSpaceOnUse">
          <stop stopColor="#399CD4" />
          <stop offset="1" stopColor="#5E5BE9" />
        </linearGradient>
      </defs>
      <g fill={`url(#${gradId})`}>
        <path d="M15.933 1.641a1 1 0 0 0-1.866 0l-1.179 3.064c-.3.781-.395 1.007-.524 1.188a2 2 0 0 1-.47.471c-.182.13-.407.224-1.189.524L7.641 8.067a1 1 0 0 0 0 1.866l3.064 1.179c.782.3 1.007.395 1.188.524.182.13.342.289.471.47.13.182.224.408.524 1.189l1.179 3.064a1 1 0 0 0 1.866 0l1.179-3.064c.3-.781.395-1.007.524-1.188q.197-.274.47-.471c.182-.13.407-.224 1.189-.524l3.064-1.179a1 1 0 0 0 0-1.866l-3.064-1.179c-.781-.3-1.007-.395-1.188-.524a2 2 0 0 1-.471-.47c-.13-.182-.224-.408-.524-1.189zM7.394 12.553a1 1 0 0 0-1.788 0l-.785 1.569c-.282.565-.368.727-.473.863a2 2 0 0 1-.363.363c-.136.104-.298.19-.863.473l-1.57.785a1 1 0 0 0 0 1.788l1.57.785c.565.282.727.369.863.473q.205.158.363.363c.105.136.19.298.473.863l.785 1.57a1 1 0 0 0 1.788 0l.785-1.57c.282-.565.368-.727.473-.863q.158-.205.363-.363c.136-.104.298-.19.863-.473l1.57-.785a1 1 0 0 0 0-1.788l-1.57-.785c-.565-.282-.727-.369-.863-.473a2 2 0 0 1-.363-.363c-.105-.136-.19-.298-.473-.863z" />
      </g>
    </svg>
  );
};

export const SvgDotsVerticalSolid: React.FC<KiraIconProps> = ({ size, width, height, fill, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgDotsVerticalSolid" {...props}>
    <g fill={fill || "currentColor"} fillRule="evenodd" clipRule="evenodd">
      <path d="M10 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0M10 5a2 2 0 1 1 4 0 2 2 0 0 1-4 0M10 19a2 2 0 1 1 4 0 2 2 0 0 1-4 0" />
    </g>
  </svg>
);

export const SvgEdit02: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 16} height={size ?? height ?? 16} fill="none" viewBox="0 0 24 24" data-name="SvgEdit02" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m18 10-4-4M2.5 21.5l3.384-.376c.414-.046.62-.069.814-.131a2 2 0 0 0 .485-.234c.17-.112.317-.259.61-.553L21 7a2.828 2.828 0 1 0-4-4L3.794 16.206c-.294.294-.442.441-.553.611a2 2 0 0 0-.233.485c-.063.193-.086.4-.132.814z"
    />
  </svg>
);

export const SvgFilePlus02: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 16} height={size ?? height ?? 16} fill="none" viewBox="0 0 24 24" data-name="SvgFilePlus02" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 10.5V6.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C17.72 2 16.88 2 15.2 2H8.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C4 4.28 4 5.12 4 6.8v10.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C6.28 22 7.12 22 8.8 22H12m2-11H8m2 4H8m8-8H8m10 14v-6m-3 3h6"
    />
  </svg>
);

export const SvgTrash01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 16} height={size ?? height ?? 16} fill="none" viewBox="0 0 24 24" data-name="SvgTrash01" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M16 6v-.8c0-1.12 0-1.68-.218-2.108a2 2 0 0 0-.874-.874C14.48 2 13.92 2 12.8 2h-1.6c-1.12 0-1.68 0-2.108.218a2 2 0 0 0-.874.874C8 3.52 8 4.08 8 5.2V6m2 5.5v5m4-5v5M3 6h18m-2 0v11.2c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C16.72 22 15.88 22 14.2 22H9.8c-1.68 0-2.52 0-3.162-.327a3 3 0 0 1-1.311-1.311C5 19.72 5 18.88 5 17.2V6"
    />
  </svg>
);

export const SvgMessageSquare02: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgMessageSquare02" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 7.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C5.28 3 6.12 3 7.8 3h8.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C21 5.28 21 6.12 21 7.8v5.4c0 1.68 0 2.52-.327 3.162a3 3 0 0 1-1.311 1.311C18.72 18 17.88 18 16.2 18h-2.516c-.624 0-.936 0-1.235.061a3 3 0 0 0-.762.267c-.27.14-.515.334-1.002.724L8.3 20.96c-.416.333-.624.5-.8.5a.5.5 0 0 1-.39-.188C7 21.135 7 20.868 7 20.336V18c-.93 0-1.395 0-1.776-.102a3 3 0 0 1-2.122-2.121C3 15.395 3 14.93 3 14z"
    />
  </svg>
);

export const SvgClock: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgClock" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 6v6l4 2m6-2c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10"
    />
  </svg>
);

export const SvgMessageChatSquare: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 24} height={size ?? height ?? 24} fill="none" viewBox="0 0 24 24" data-name="SvgMessageChatSquare" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m10 15-3.075 3.114c-.43.434-.644.651-.828.667a.5.5 0 0 1-.421-.173c-.12-.14-.12-.446-.12-1.056v-1.56c0-.548-.449-.944-.99-1.024a3 3 0 0 1-2.534-2.533C2 12.219 2 11.96 2 11.445V6.8c0-1.68 0-2.52.327-3.162a3 3 0 0 1 1.311-1.311C4.28 2 5.12 2 6.8 2h7.4c1.68 0 2.52 0 3.162.327a3 3 0 0 1 1.311 1.311C19 4.28 19 5.12 19 6.8V11m0 11-2.176-1.513c-.306-.213-.46-.32-.626-.395a2 2 0 0 0-.462-.145c-.18-.033-.367-.033-.74-.033H13.2c-1.12 0-1.68 0-2.108-.218a2 2 0 0 1-.874-.874C10 18.394 10 17.834 10 16.714V14.2c0-1.12 0-1.68.218-2.108a2 2 0 0 1 .874-.874C11.52 11 12.08 11 13.2 11h5.6c1.12 0 1.68 0 2.108.218a2 2 0 0 1 .874.874C22 12.52 22 13.08 22 14.2v2.714c0 .932 0 1.398-.152 1.766a2 2 0 0 1-1.083 1.082c-.367.152-.833.152-1.765.152z"
    />
  </svg>
);

export const SvgAttachment01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 16} height={size ?? height ?? 16} fill="none" viewBox="0 0 24 24" data-name="SvgAttachment01" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m21.153 10.9-9.016 9.015a5.25 5.25 0 1 1-7.425-7.424l9.016-9.016a3.5 3.5 0 1 1 4.95 4.95l-8.662 8.662a1.75 1.75 0 0 1-2.475-2.475l7.601-7.602"
    />
  </svg>
);

export const SvgSend03Solid: React.FC<KiraIconProps> = ({ size, width, height, fill, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 16} height={size ?? height ?? 16} fill="none" viewBox="0 0 24 24" data-name="SvgSend03Solid" {...props}>
    <path
      fill={fill || "currentColor"}
      d="M22.126 12.665a1.5 1.5 0 0 0 0-1.33c-.182-.369-.502-.562-.668-.656a9 9 0 0 0-.636-.305L4.038 2.82a9 9 0 0 0-.662-.278c-.18-.062-.543-.177-.945-.065a1.5 1.5 0 0 0-.994.898c-.153.388-.076.76-.033.946.048.202.129.445.21.688l1.624 4.894c.13.394.196.591.317.737a1 1 0 0 0 .402.29c.176.069.384.069.8.069H12a1 1 0 1 1 0 2H4.775c-.414 0-.621 0-.797.07a1 1 0 0 0-.401.288c-.122.145-.188.341-.32.734L1.62 18.984c-.081.243-.162.486-.21.688-.045.186-.123.56.03.948.17.44.54.773.994.9.402.112.766-.002.946-.065.197-.068.43-.173.664-.278l16.778-7.55c.228-.103.457-.206.636-.306.166-.094.486-.287.668-.656"
    />
  </svg>
);

export const SvgSliders04: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 14} height={size ?? height ?? 14} fill="none" viewBox="0 0 24 24" data-name="SvgSliders04" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 8h12m0 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0m-6 8h12M9 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0"
    />
  </svg>
);

export const SvgGripDotsSolid: React.FC<KiraIconProps> = ({ size, width, height, fill, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 14} height={size ?? height ?? 14} fill="none" viewBox="0 0 24 24" data-name="SvgGripDotsSolid" {...props}>
    <g fill={fill || "currentColor"} fillRule="evenodd" clipRule="evenodd">
      <path d="M13.5 5a2 2 0 1 1 4 0 2 2 0 0 1-4 0M13.5 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0M13.5 19a2 2 0 1 1 4 0 2 2 0 0 1-4 0M6.5 5a2 2 0 1 1 4 0 2 2 0 0 1-4 0M6.5 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0M6.5 19a2 2 0 1 1 4 0 2 2 0 0 1-4 0" />
    </g>
  </svg>
);

export const SvgMaximize01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgMaximize01" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m14 10 7-7m0 0h-6m6 0v6m-11 5-7 7m0 0h6m-6 0v-6"
    />
  </svg>
);

export const SvgFilterFunnel02: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgFilterFunnel02" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3.386 5.667C2.63 4.822 2.25 4.399 2.237 4.04a1 1 0 0 1 .363-.811C2.877 3 3.444 3 4.578 3h14.843c1.134 0 1.702 0 1.979.229a1 1 0 0 1 .362.81c-.014.36-.392.783-1.148 1.628l-5.707 6.377c-.15.169-.226.253-.28.35a1 1 0 0 0-.103.27c-.024.108-.024.221-.024.447v5.347c0 .196 0 .294-.032.378a.5.5 0 0 1-.132.196c-.067.06-.158.097-.34.17l-3.4 1.36c-.367.146-.55.22-.698.189a.5.5 0 0 1-.315-.213c-.083-.126-.083-.324-.083-.72v-6.707c0-.226 0-.339-.024-.446a1 1 0 0 0-.104-.272c-.054-.096-.13-.18-.28-.349z"
    />
  </svg>
);

export const SvgPalette: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 18} height={size ?? height ?? 18} fill="none" viewBox="0 0 24 24" data-name="SvgPalette" {...props}>
    <g
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12c0 5.523 4.477 10 10 10a3 3 0 0 0 3-3v-.5c0-.464 0-.697.026-.892a3 3 0 0 1 2.582-2.582c.195-.026.428-.026.892-.026h.5a3 3 0 0 0 3-3c0-5.523-4.477-10-10-10S2 6.477 2 12" />
      <path d="M7 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2M16 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2M10 8a1 1 0 1 0 0-2 1 1 0 0 0 0 2" />
    </g>
  </svg>
);

export const SvgSend01: React.FC<KiraIconProps> = ({ size, width, height, strokeWidth, stroke, ...props }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width={size ?? width ?? 16} height={size ?? height ?? 16} fill="none" viewBox="0 0 24 24" data-name="SvgSend01" {...props}>
    <path
      stroke={stroke || "currentColor"}
      strokeWidth={strokeWidth || 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M10.5 13.5 21 3M10.626 13.828l2.628 6.758c.232.596.347.893.514.98a.5.5 0 0 0 .462 0c.167-.086.283-.384.515-.979L21.336 3.7c.21-.537.315-.805.257-.977a.5.5 0 0 0-.315-.316c-.172-.057-.44.048-.978.257L3.413 9.253c-.596.233-.893.349-.98.516a.5.5 0 0 0 0 .461c.087.167.385.283.98.514l6.758 2.629c.121.047.182.07.233.106a.5.5 0 0 1 .116.117c.037.051.06.111.107.232"
    />
  </svg>
);
