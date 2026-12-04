import base64
from io import BytesIO
from PIL import Image, ImageOps
from rest_framework import serializers


def thumbnail(value, error_message='Choose a valid pet photo.'):
    if not value:
        return ''
    try:
        prefix, encoded = value.split(',', 1)
        if prefix != 'data:image/jpeg;base64' or len(encoded) > 350000:
            raise ValueError()
        with Image.open(BytesIO(base64.b64decode(encoded, validate=True))) as image:
            if image.format != 'JPEG' or max(image.size) > 1024:
                raise ValueError()
            image = ImageOps.exif_transpose(image).convert('RGB')
            image.thumbnail((420, 420))
            output = BytesIO()
            image.save(output, format='JPEG', quality=76)
        return 'data:image/jpeg;base64,' + base64.b64encode(output.getvalue()).decode('ascii')
    except (ValueError, OSError, Image.DecompressionBombError):
        raise serializers.ValidationError(error_message)
