import type { StyleProp, ViewStyle } from "react-native";

export type GameTrailerPlayerProps = {
  gameId: number;
  height: number;
  videoId: string;
  width: number;
  style?: StyleProp<ViewStyle>;
};
