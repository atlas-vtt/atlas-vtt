import type { TFile } from 'obsidian';

export interface ApiVersion {
    readonly major: number;
    readonly minor: number;
}
export type Remove = () => void;
export type SettingMount = (el: HTMLElement) => (() => void) | void;
export type AssetManagerTabId = 'scenes' | 'maps' | 'encounters' | 'tokens' | 'party' | 'books';
export interface AssetManagerShow {
    readonly ids?: readonly string[];
    readonly search?: string;
}
export interface ViewOverlayHost {
    readonly el: HTMLElement;
    readonly onGone: (listener: () => void) => Remove;
    readonly setModal: (modal: boolean) => void;
}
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
export interface DiceRollOptions {
    readonly label?: string;
    readonly abilityName?: string;
    readonly advantage?: 'advantage' | 'disadvantage';
    readonly document?: Document;
    readonly collectionId?: string;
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
    readonly statblocks: {
        readonly templates: () => readonly TemplateSummary[];
        readonly sheet: (host: HTMLElement, props: StatblockSheetProps) => SheetHandle;
    };
    readonly gameSystems: {
        readonly list: () => readonly GameSystemSummary[];
    };
    readonly collections: {
        readonly list: () => readonly CollectionSummary[];
        readonly defaultId: () => string | null;
        readonly createWithDialog: () => Promise<CollectionSummary | null>;
    };
    readonly libraryTokens: {
        readonly list: (collectionId: string) => Promise<readonly LibraryTokenSummary[]>;
        readonly create: (token: NewToken) => Promise<CreatedToken>;
        readonly update: (id: string, change: TokenChange) => Promise<CreatedToken | null>;
        readonly remove: (ids: readonly string[]) => Promise<void>;
        readonly ring: () => TokenRing;
    };
    readonly libraryMaps: {
        readonly create: (map: NewMap) => Promise<CreatedMap>;
    };
    readonly books: {
        readonly setProvider: (provider: BookProvider) => Remove;
        readonly upsert: (book: BookUpsert) => Promise<void>;
        readonly remove: (id: string) => Promise<void>;
        readonly list: () => Promise<readonly BookSummary[]>;
    };
    readonly assetManager: {
        readonly open: (tab?: AssetManagerTabId, show?: AssetManagerShow) => void;
        readonly close: () => void;
    };
    readonly playerView: {
        readonly showImage: (image: ArrayBuffer, name: string) => Promise<boolean>;
        readonly handoutShown: () => boolean;
        readonly onHandoutChange: (listener: () => void) => Remove;
        readonly takeBackHandout: () => void;
    };
    readonly views: {
        readonly overlayHost: () => Promise<ViewOverlayHost | null>;
    };
    readonly dice: {
        readonly roll: (formula: string, options?: DiceRollOptions) => boolean;
        readonly rolls: (text: string) => readonly {
            readonly text: string;
            readonly formula: string | null;
        }[];
    };
}
export interface StatblockRoleSummary {
    readonly id: string;
    readonly name: string;
    readonly templateId: string;
}
export interface GameSystemSummary {
    readonly id: string;
    readonly name: string;
    readonly builtIn: boolean;
    readonly statblockRoles: readonly StatblockRoleSummary[];
}
export interface CollectionSummary {
    readonly id: string;
    readonly name: string;
    readonly systemId: string | null;
    readonly statblockRoles: readonly StatblockRoleSummary[];
}
export interface NewToken {
    readonly collectionId: string;
    readonly name: string;
    readonly image: ArrayBuffer;
    readonly statblockPath?: string;
    readonly tags?: readonly string[];
}
export interface TokenChange {
    readonly name?: string;
    readonly image?: ArrayBuffer;
    readonly statblockPath?: string;
    readonly tags?: readonly string[];
}
export interface CreatedToken {
    readonly id: string;
    readonly imagePath: string;
}
export interface LibraryTokenSummary {
    readonly id: string;
    readonly name: string;
    readonly imagePath: string;
    readonly statblockPath?: string;
    readonly tags: readonly string[];
}
export interface PictureCircle {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
}
export interface TokenRing {
    readonly opening: PictureCircle;
    readonly outer: PictureCircle;
    readonly picture: string;
}
export interface NewMap {
    readonly collectionId: string;
    readonly name: string;
    readonly image: ArrayBuffer;
    readonly tags?: readonly string[];
    readonly createScene?: boolean;
}
export interface CreatedMap {
    readonly id: string;
    readonly mapFilePath: string;
    readonly sceneId?: string;
    readonly scenePath?: string;
}
export interface TemplateSummary {
    readonly id: string;
    readonly name: string;
    readonly builtIn: boolean;
}
export interface StatblockSheetProps {
    readonly templateId?: string;
    readonly template?: unknown;
    readonly values: Readonly<Record<string, unknown>>;
    readonly onChange: (values: Record<string, unknown>) => void;
    readonly art?: SheetArt;
    readonly marks?: Readonly<Record<string, FieldMark>>;
    readonly onAccept?: (key: string) => void;
    readonly onHover?: (key: string | null) => void;
    readonly onFix?: (key: string) => void;
}
export interface FieldMark {
    readonly text: string;
    readonly tone?: 'doubt' | 'changed';
}
export interface SheetArt {
    readonly src: string | null;
    readonly collectionId?: string;
    readonly onChoose: (choice: ArtChoice) => void;
}
export type ArtChoice = {
    readonly kind: 'token';
    readonly tokenId: string;
    readonly imagePath: string;
    readonly name: string;
    readonly linkedNote: string | null;
} | {
    readonly kind: 'image';
    readonly path: string;
} | {
    readonly kind: 'remove';
};
export interface SheetHandle {
    update: (props: StatblockSheetProps) => void;
    destroy: () => void;
}
export interface BookStatus {
    readonly line: string;
    readonly progress: number | null;
    readonly unopened?: boolean;
}
export interface PendingBook {
    readonly key: string;
    readonly name: string;
    readonly collectionId: string;
    readonly progress: number | null;
    readonly bookId?: string | null;
    readonly aspect?: number | null;
}
export interface BookRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
export interface BookMenuItem {
    readonly title: string;
    readonly icon: string;
    readonly run: () => void;
}
export interface BookBookmark {
    readonly bookId: string;
    readonly page: number;
    readonly name: string;
}
export interface PageShown {
    sized: (aspect: number) => void;
    drawn: () => void;
    failed: () => void;
}
export interface StashPageRequest {
    readonly bookId: string;
    readonly label: string;
    readonly thumbnail?: string | null;
    readonly from?: BookRect | null;
    readonly corner?: number | null;
    readonly target?: () => BookRect | null;
    readonly onShow: () => void;
    readonly onClose: () => void;
}
export interface BookProvider {
    readonly id: string;
    open: (bookId: string, from?: BookRect) => void;
    openAt?: (bookId: string, subpath: string) => void;
    showPage?: (bookId: string, subpath: string, host: HTMLElement, shown: PageShown) => Remove;
    stashPage?: (request: StashPageRequest) => Remove;
    add: (collectionId: string) => void;
    drop: (file: File | TFile, collectionId: string) => void;
    status: (bookId: string) => BookStatus | null;
    subscribe: (listener: () => void) => Remove;
    pending?: () => readonly PendingBook[];
    show?: (bookId: string, host: HTMLElement) => Remove;
    search?: (query: string, collectionId: string, host: HTMLElement) => Remove;
    menu?: (bookId: string) => readonly BookMenuItem[];
    bookmarks?: () => Promise<readonly BookBookmark[]>;
    forget: (bookId: string) => Promise<void>;
    collectionChanged: (bookId: string, collectionId: string, by: 'user' | 'atlas') => void;
}
export interface BookUpsert {
    readonly id: string;
    readonly name: string;
    readonly collectionId: string | null;
    readonly coverPath: string | null;
    readonly pdfPath: string | null;
    readonly workedAt?: number | null;
    readonly aspect?: number | null;
}
export interface BookSummary {
    readonly id: string;
    readonly name: string;
    readonly collectionId: string;
    readonly tags: readonly string[];
    readonly coverPath: string | null;
    readonly pdfPath: string | null;
    readonly aspect: number | null;
    readonly provider: string;
}
