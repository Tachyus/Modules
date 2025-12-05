import flask
import io
import matplotlib
matplotlib.use("Agg")  # No graphic interface mode
import matplotlib.pyplot as plt

def main():
    plt.figure()
    plt.plot([1, 2, 3], [4, 5, 6])
    plt.title("Test Matplotlib")

    img_bytes = io.BytesIO()
    plt.savefig(img_bytes, format="png")
    plt.close() 
    img_bytes.seek(0)

    response = flask.Response(img_bytes.getvalue(), mimetype="image/png")
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS, DELETE, PUT"
    response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
    response.status_code = 200

    return response
