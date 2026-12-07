// Font Awesome icons, bundled locally (no CDN). Only the icons registered here
// end up in the bundle; view configurations reference them by name, e.g.
// { "type": "tab", "icon": "heart-pulse" }.
import { library, type IconDefinition } from '@fortawesome/fontawesome-svg-core';
import {
  faArrowRightFromBracket,
  faBackwardStep,
  faForwardStep,
  faChevronLeft,
  faMagnifyingGlassPlus,
  faMagnifyingGlassMinus,
  faXmark,
  faFileLines,
  faNotesMedical,
  faStar,
  faCommentMedical,
  faClipboardList,
  faUserDoctor,
  faBedPulse,
  faBolt,
  faChartColumn,
  faChartLine,
  faChevronRight,
  faCircleCheck,
  faCircleExclamation,
  faCircleXmark,
  faClock,
  faClockRotateLeft,
  faCloudArrowUp,
  faCode,
  faCubes,
  faDatabase,
  faDroplet,
  faFileCode,
  faFilter,
  faFlask,
  faFloppyDisk,
  faFont,
  faGauge,
  faGear,
  faHashtag,
  faHeartPulse,
  faHospital,
  faHospitalUser,
  faIdCard,
  faLayerGroup,
  faLock,
  faLockOpen,
  faLungs,
  faMagnifyingGlass,
  faPills,
  faPlay,
  faPlus,
  faRotateRight,
  faServer,
  faShieldHalved,
  faSliders,
  faSpinner,
  faStethoscope,
  faSyringe,
  faWeightScale,
  faTable,
  faTableList,
  faTemperatureHalf,
  faToggleOn,
  faTrashCan,
  faTriangleExclamation,
  faUser,
  faUserShield,
  faUsers,
  faVial,
  faWaveSquare,
  faXRay,
} from '@fortawesome/free-solid-svg-icons';
import { faCalendar, faCircle } from '@fortawesome/free-regular-svg-icons';

const ICONS: IconDefinition[] = [
  faBackwardStep, faForwardStep, faChevronLeft, faMagnifyingGlassPlus, faMagnifyingGlassMinus, faXmark, faFileLines, faNotesMedical, faStar, faCommentMedical, faClipboardList, faUserDoctor,
  faArrowRightFromBracket, faBedPulse, faBolt, faCalendar, faChartColumn, faChartLine, faChevronRight, faCircle,
  faCircleCheck, faCircleExclamation, faCircleXmark, faClock, faClockRotateLeft, faCloudArrowUp, faCode, faCubes,
  faDatabase, faDroplet, faFileCode, faFilter, faFlask, faFloppyDisk, faFont, faGauge, faGear, faHashtag,
  faHeartPulse, faHospital, faHospitalUser, faIdCard, faLayerGroup, faLock, faLockOpen, faLungs, faMagnifyingGlass,
  faPills, faPlay, faPlus, faRotateRight, faServer, faShieldHalved, faSliders, faSpinner, faStethoscope, faSyringe, faWeightScale, faTable,
  faTableList, faTemperatureHalf, faToggleOn, faTrashCan, faTriangleExclamation, faUser, faUserShield, faUsers,
  faVial, faWaveSquare, faXRay,
];

export function registerIcons() {
  library.add(...ICONS);
}

const NAMES = new Set(ICONS.map((i) => i.iconName));

/** Icon name from configuration, if it is a registered icon. */
export const knownIcon = (name: unknown): string | null => (typeof name === 'string' && NAMES.has(name as never) ? name : null);

/** Default icon per item datatype (catalogs, element headers). */
export const DATATYPE_ICONS: Record<string, string> = {
  number: 'hashtag',
  integer: 'hashtag',
  string: 'font',
  boolean: 'toggle-on',
  datetime: 'calendar',
  json: 'code',
  'time-series': 'wave-square',
  'irregular-time-series': 'chart-line',
  table: 'table',
  'binary-ref': 'x-ray',
  'context-list': 'layer-group',
};
