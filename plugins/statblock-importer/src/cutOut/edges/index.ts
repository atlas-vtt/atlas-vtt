export type {
  BorderTouches,
  EdgeFacts,
  GroundKind,
  PreparedEdgePicture,
  SettledCutOut,
} from './edgeTypes';
export { prepareEdgePicture } from './preparePicture';
export { cutFromPaper, settleEdges, settleEdgesWithFacts, settlePreparedEdges } from './settleEdges';
