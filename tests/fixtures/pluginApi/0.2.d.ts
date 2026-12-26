export interface ApiVersion {
    readonly major: number;
    readonly minor: number;
}
export type Remove = () => void;
export type SettingMount = (el: HTMLElement) => (() => void) | void;
export interface TokenOverlay {
    readonly image: string;
    readonly span: number;
}
export interface TokenHandle {
    readonly id: string;
    readonly name: string;
    readonly x: number;
    readonly y: number;
}
export interface TokenMove {
    readonly id: string;
    readonly x: number;
    readonly y: number;
}
export interface PlaceOptions {
    readonly moving?: boolean;
}
export interface AtlasApi {
    readonly apiVersion: ApiVersion;
    readonly atlasVersion: string;
    readonly appearance: {
        readonly addSetting: (mount: SettingMount) => Remove;
    };
    readonly tokens: {
        readonly addOverlay: (overlay: TokenOverlay) => Remove;
        readonly list: () => readonly TokenHandle[];
        readonly cellSize: () => number | null;
        readonly onChange: (listener: () => void) => Remove;
        readonly place: (moves: readonly TokenMove[], options?: PlaceOptions) => void;
    };
}
