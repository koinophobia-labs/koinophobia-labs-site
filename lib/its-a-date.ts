import { STUDIO_URL } from "./seo";

/**
 * It's a Date: the one link both apps share ("Planned with It's a Date", the partner
 * invite, the check-in setup message). Until the app is in the stores the page says
 * "coming soon" and shows no store buttons; flip ITS_A_DATE_LIVE at launch.
 */
export const ITS_A_DATE_PATH = "/its-a-date";
export const ITS_A_DATE_URL = `${STUDIO_URL}${ITS_A_DATE_PATH}`;
export const ITS_A_DATE_OG_IMAGE = `${STUDIO_URL}/its-a-date/og.png`;

export const ITS_A_DATE_LIVE = false;
export const ITS_A_DATE_APP_STORE_ID = "6840362515";
export const ITS_A_DATE_APP_STORE_URL = `https://apps.apple.com/app/id${ITS_A_DATE_APP_STORE_ID}`;
export const ITS_A_DATE_ANDROID_PACKAGE = "com.koinophobialabs.itsadate";
export const ITS_A_DATE_PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${ITS_A_DATE_ANDROID_PACKAGE}`;
