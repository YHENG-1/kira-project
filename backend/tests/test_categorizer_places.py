"""Place names in card descriptors must not steer the learned classifier (a San Francisco hotel is not software)."""
from backend.app.ai.normalize import fingerprint, merchant_core


def test_merchant_core_strips_cities_and_states_but_fingerprint_keeps_them():
    assert merchant_core("MARRIOTT SF MARQUIS SAN FRANCISCO CA") == "MARRIOTT MARQUIS"
    assert merchant_core("GITHUB, INC. SAN FRANCISCO CA") == "GITHUB INC"
    assert merchant_core("SQ *KOPI KING KUALA LUMPUR") == "KOPI KING"
    assert merchant_core("LA COLOMBE COFFEE") == "LA COLOMBE COFFEE"
    # rules and entity resolution still see the full descriptor
    assert fingerprint("MARRIOTT SF MARQUIS SAN FRANCISCO CA") == "MARRIOTT SF MARQUIS SAN FRANCISCO"
