export type RoadGroup = 'OceanDrive' | 'CollinsAve' | 'WashingtonAve' | 'WideRoads';

export type PropertyRole =
  | 'FamilyHouse'
  | 'CriminalOrgHQ'
  | 'RegisteredFront'
  | 'CivicLandmark';

export type ReviewStatus = 'planned' | 'approved' | 'needs-change';

export type ViewMode = '2d' | 'iso';

export type Point2D = readonly [number, number];
export type Polygon2D = readonly Point2D[];

export interface MapMeta {
  readonly surveyBuildingCount: number;
  readonly surveyRoadPartCount: number;
  readonly groundY: number;
  readonly studsPerMeter: number;
}

export interface IslandDistrict {
  readonly id: string;
  readonly displayName: string;
  readonly protected: boolean;
  readonly contestable: boolean;
  readonly color: string;
  readonly archStyle: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly services: readonly string[];
  readonly activities: readonly string[];
  readonly landmarks: readonly string[];
  readonly description: string;
}

export interface RoadCurve {
  readonly group: RoadGroup;
  readonly name: string;
  readonly ax: number;
  readonly az: number;
  readonly cx: number;
  readonly cz: number;
  readonly bx: number;
  readonly bz: number;
  readonly width: number;
}

export interface Intersection {
  readonly group: RoadGroup;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface SidewalkPad {
  readonly group: RoadGroup;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly sx: number;
  readonly sz: number;
}

export interface ExistingBuilding {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly islandDistrict: string;
  readonly cls: string;
  readonly parts: number | null;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly yaw?: number;
  readonly minY?: number;
  readonly maxY?: number;
  readonly poly?: Polygon2D;
  readonly isUtility: boolean;
}

export interface PlannedBuilding {
  readonly id: string;
  readonly name: string;
  readonly streetAddress?: string;
  readonly zoningCode?: string;
  readonly category: string;
  readonly islandDistrict: string;
  readonly archStyle: string;
  readonly propertyRole: PropertyRole;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly stories: number;
  readonly color: string;
  readonly polygon?: Polygon2D;
  readonly buildablePoly?: Polygon2D;
  readonly edgeLengths?: readonly number[];
  readonly frontageStuds?: number;
  readonly depthStuds?: number;
  readonly areaStuds2?: number;
  readonly areaM2?: number;
  readonly bearingDeg?: number;
  readonly roadSetbackStuds?: number;
  readonly sideSeparationStuds?: number;
  readonly rearAlleyStuds?: number;
  readonly notes: string;
  readonly status?: ReviewStatus;
}

export interface TurfNode {
  readonly id: string;
  readonly displayName: string;
  readonly districtId: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly eligibleClaimants?: string;
  readonly holderType: 'Unclaimed' | 'PlayerCriminalOrg' | 'OfficialGang' | 'CivicHold';
  readonly orgId: string;
  readonly orgName: string;
  readonly color: string;
  readonly notes: string;
}

export interface MapLayers {
  districts: boolean;
  roads: boolean;
  pads: boolean;
  existing: boolean;
  planned: boolean;
  turf: boolean;
  miamiRef: boolean;
  grid: boolean;
  labels: boolean;
}

export interface CameraState {
  x: number;
  z: number;
  zoom: number;
  isoQuad: number;
  isoHScale: number;
}

export type MapEntityRef =
  | { kind: 'existing'; item: ExistingBuilding }
  | { kind: 'planned'; item: PlannedBuilding }
  | { kind: 'turf'; item: TurfNode };
