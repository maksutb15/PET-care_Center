from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('users', '0006_clinic_recovery_request')]
    operations = [
        migrations.AddField(
            model_name='customuser', name='backup_code_digest',
            field=models.CharField(max_length=64, blank=True, default='', editable=False),
        ),
    ]
