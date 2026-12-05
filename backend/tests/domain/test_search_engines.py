from idraft.domain.search_engines import collected


def test_bing_is_collected_only_when_switched_on() -> None:
    assert collected(False) == ("google",)
    assert collected(True) == ("google", "bing")
