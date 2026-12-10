"""An oversized page is read at a lower resolution, not killed mid-read.

A photograph is filed as a one-page PDF sized so one image pixel is one pixel at the
OCR raster density. A 35-megapixel phone scan therefore came back as a 35-megapixel
raster, Tesseract exceeded the worker's memory limit, was killed, and the job was
recorded as `text_source_unavailable` - a legitimate scan that could never be read.

The cap applies only to the temporary image OCR reads. The stored evidence is not
touched, and word boxes stay correct because they are scaled by the resolution used.
"""
import pytest

from infra.textsource import MAX_RASTER_PIXELS, RASTER_DPI, raster_dpi


def test_an_a4_page_is_read_at_the_normal_density():
    assert raster_dpi(595, 842) == RASTER_DPI


def test_a_page_too_large_at_the_normal_density_is_read_at_a_lower_one():
    # An A4 page photographed at 600 dpi, re-encoded at 200 dpi: 24.8 x 35.1 inches.
    width, height = 4960 * 72 / RASTER_DPI, 7016 * 72 / RASTER_DPI
    dpi = raster_dpi(width, height)
    assert dpi < RASTER_DPI
    pixels = (width / 72 * dpi) * (height / 72 * dpi)
    assert pixels <= MAX_RASTER_PIXELS


@pytest.mark.parametrize("width,height", [(0, 842), (595, 0)])
def test_a_degenerate_page_does_not_divide_by_zero(width, height):
    assert raster_dpi(width, height) == RASTER_DPI


def test_the_cap_still_leaves_enough_resolution_to_read():
    # Never below a floor at which ordinary print stops being legible to OCR.
    assert raster_dpi(10_000, 10_000) >= 72


def test_a_rendered_page_is_capped_for_the_screen_too():
    from api.documents import MAX_PAGE_PIXELS, PAGE_ZOOM, page_zoom

    assert page_zoom(595, 842) == PAGE_ZOOM, "an A4 page renders at the usual zoom"
    width, height = 4960 * 72 / RASTER_DPI, 7016 * 72 / RASTER_DPI
    zoom = page_zoom(width, height)
    assert zoom < PAGE_ZOOM
    assert (width * zoom) * (height * zoom) <= MAX_PAGE_PIXELS * 1.0001
