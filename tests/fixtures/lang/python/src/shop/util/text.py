from . import helpers
from .. import core
from ..core import *


def shout(s):
    return helpers.slug(s).upper() + str(Engine)
