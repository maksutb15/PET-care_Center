from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('payments', '0003_payment_order_payment_payment_exactly_one_target_and_more')]

    operations = [
        migrations.AddField(
            model_name='payment', name='checkout_generation', field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name='refund', name='status',
            field=models.CharField(max_length=12, default='succeeded', choices=[
                ('pending', 'Pending'), ('succeeded', 'Succeeded'), ('failed', 'Failed'),
            ]),
        ),
        migrations.AddField(
            model_name='refund', name='request_key', field=models.CharField(max_length=128, null=True, blank=True),
        ),
        migrations.AddConstraint(
            model_name='refund', constraint=models.UniqueConstraint(fields=('payment', 'request_key'), name='payment_refund_request_key'),
        ),
    ]
