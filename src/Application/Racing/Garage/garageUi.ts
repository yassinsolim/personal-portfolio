// Forza / GT7 style Garage navigation state with strict View <-> Customization
// coupling: entering Interior view automatically switches to the Interior tab
// and locks exterior paint options until the player switches back to Exterior.

export type GarageTab = 'cars' | 'exterior' | 'interior' | 'wheels' | 'tune';
export type ExteriorGarageTab = Exclude<GarageTab, 'interior'>;
export type GarageCameraFocus = 'exterior' | 'interior' | 'wheels';

export type GarageTabMeta = {
    id: GarageTab;
    label: string;
    shortLabel: string;
    focus: GarageCameraFocus;
};

export const GARAGE_TABS: readonly GarageTabMeta[] = [
    { id: 'cars', label: 'Cars', shortLabel: 'Cars', focus: 'exterior' },
    { id: 'exterior', label: 'Exterior', shortLabel: 'Exterior', focus: 'exterior' },
    { id: 'interior', label: 'Interior', shortLabel: 'Interior', focus: 'interior' },
    { id: 'wheels', label: 'Wheels & Stance', shortLabel: 'Wheels', focus: 'wheels' },
    { id: 'tune', label: 'Tune & Upgrades', shortLabel: 'Tune', focus: 'exterior' },
];

export type GarageNavState = {
    tab: GarageTab;
    inside: boolean;
    lastExteriorTab: ExteriorGarageTab;
};

export const INITIAL_GARAGE_NAV: GarageNavState = {
    tab: 'exterior',
    inside: false,
    lastExteriorTab: 'exterior',
};

export const cameraFocusForTab = (tab: GarageTab): GarageCameraFocus =>
    tab === 'interior' ? 'interior' : tab === 'wheels' ? 'wheels' : 'exterior';

// Clicking any tab automatically drives the matching camera mode.
export const selectGarageTab = (
    state: GarageNavState,
    tab: GarageTab
): GarageNavState => {
    if (tab === 'interior') {
        return {
            tab: 'interior',
            inside: true,
            lastExteriorTab: state.lastExteriorTab,
        };
    }
    return {
        tab,
        inside: false,
        lastExteriorTab: tab,
    };
};

// Clicking the Exterior / Interior camera view toggle strictly couples the active
// customization tab so exterior paint is never shown or editable while inside.
export const selectGarageView = (
    state: GarageNavState,
    inside: boolean
): GarageNavState => {
    if (inside) {
        return {
            tab: 'interior',
            inside: true,
            lastExteriorTab: state.tab === 'interior' ? state.lastExteriorTab : state.tab,
        };
    }
    return {
        tab: state.tab === 'interior' ? state.lastExteriorTab : state.tab,
        inside: false,
        lastExteriorTab: state.lastExteriorTab,
    };
};

// Keyboard Q/E and gamepad LB/RB tab cycling, preserving strict view coupling.
export const cycleGarageTab = (
    state: GarageNavState,
    direction: -1 | 1
): GarageNavState => {
    const index = GARAGE_TABS.findIndex((item) => item.id === state.tab);
    const count = GARAGE_TABS.length;
    const next = GARAGE_TABS[((index < 0 ? 0 : index) + direction + count) % count].id;
    return selectGarageTab(state, next);
};

// Exterior paint/finish/aero controls are strictly locked while in Interior view.
export const canEditExteriorPaint = (state: GarageNavState) =>
    !state.inside && state.tab === 'exterior';

// Interior upholstery controls are active in Interior view.
export const canEditInteriorColor = (state: GarageNavState) =>
    state.inside && state.tab === 'interior';
