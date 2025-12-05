# Welcome to server function builder
# Default api's
# flask      Library for http response structure

import flask
import json
import pandas as pd

def main():
    method = flask.request.method

    df = pd.DataFrame({
        "col1": [1, 2, 3],
        "col2": ["a", "b", "c"]
    })
    pandas_output = df.to_dict(orient="records")
    data = {
        "result": "Basic response",
        "pandas_ok": True,
        "sample": pandas_output
    }
    response = flask.Response(
        json.dumps(data),
        mimetype="application/json"
    )
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS, DELETE, PUT"
    response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
    response.status_code = 200

    return response
