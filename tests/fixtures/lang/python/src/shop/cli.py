"""Command line.

import shop.fake  -- inside a docstring, not an import
import plugins.extra
"""
import sys, shop.util.helpers as h
from shop import (
    core,  # trailing comment
    util,
)
from shop.util import text, missing_name
import numpy as np
from requests import get

MESSAGE = 'from shop import fake'
PATTERN = rb"import shop.raw"


def main():
    print(h.slug(sys.argv[0]), core, util, text, np, get, MESSAGE, PATTERN)
