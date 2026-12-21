/**
 * Test site only: lets a tester view a league as its league host or as a
 * regular player, stored in this browser per league membership. It only
 * changes what the screens show. The database still decides who may make
 * host-only changes (admins already can in every league).
 */
const IS_TEST_SITE = import.meta.env.VITE_SITE_ENV === 'test' || import.meta.env.DEV;
const KEY = (membershipId: number | string) => `gymcord-test-host:${membershipId}`;

export function hostOverride(membershipId: number | string | null | undefined): boolean | null {
    if (!IS_TEST_SITE || membershipId == null) return null;
    const v = localStorage.getItem(KEY(membershipId));
    return v === '1' ? true : v === '0' ? false : null;
}

export function setHostOverride(membershipId: number | string, value: boolean | null) {
    if (value == null) localStorage.removeItem(KEY(membershipId));
    else localStorage.setItem(KEY(membershipId), value ? '1' : '0');
}

/** Applies the test-site override, if any, to the real host check. */
export function withHostOverride(membershipId: number | string | null | undefined, real: boolean): boolean {
    return hostOverride(membershipId) ?? real;
}
