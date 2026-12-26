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
export interface AtlasApi {
    readonly apiVersion: ApiVersion;
    readonly atlasVersion: string;
    readonly appearance: {
        readonly addSetting: (mount: SettingMount) => Remove;
    };
    readonly tokens: {
        readonly addOverlay: (overlay: TokenOverlay) => Remove;
    };
}
