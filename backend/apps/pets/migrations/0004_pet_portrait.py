from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('pets', '0003_pet_size')]
    operations = [migrations.AddField(model_name='pet', name='portrait', field=models.TextField(blank=True, default=''))]
